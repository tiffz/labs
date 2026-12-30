/**
 * Two effect mistakes that ESLint's own rules allow (docs/REACT_EFFECTS.md), and a wait that a
 * hidden tab never ends.
 * They run inside `npm run lint`, so they add no CI job.
 */

const SKIP_KEYS = new Set(['parent', 'loc', 'range']);
const isFunction = (n) => /^(ArrowFunction|Function)/.test(n.type);

/** Visit `node` and its children. `visit` returns false to skip a node's children. */
function walk(node, visit) {
  if (!node || typeof node.type !== 'string' || visit(node) === false) return;
  for (const key of Object.keys(node)) {
    if (SKIP_KEYS.has(key)) continue;
    const child = node[key];
    if (Array.isArray(child)) child.forEach((c) => c && walk(c, visit));
    else if (child && typeof child === 'object') walk(child, visit);
  }
}

/** The callback of a useEffect that can run again, or null. A `[]` effect runs once, so it cannot race itself. */
function rerunningEffect(call) {
  const name = call.callee.type === 'MemberExpression' ? call.callee.property.name : call.callee.name;
  if (name !== 'useEffect' && name !== 'useLayoutEffect') return null;
  const [callback, deps] = call.arguments;
  if (!callback || !isFunction(callback)) return null;
  if (deps?.type === 'ArrayExpression' && deps.elements.length === 0) return null;
  return callback;
}

const setterName = (n) =>
  n.type === 'CallExpression' && n.callee.type === 'Identifier' && /^set[A-Z]/.test(n.callee.name)
    ? n.callee.name
    : null;

const isTimer = (name) => name === 'setTimeout' || name === 'setInterval';

/** `ref.current === x` or `!==`: a run counter, or a check for a value we published ourselves. */
const comparesRef = (n) =>
  n.type === 'BinaryExpression' &&
  /^[!=]==$/.test(n.operator) &&
  [n.left, n.right].some((s) => s.type === 'MemberExpression' && s.property.name === 'current');

/** Does this effect ignore, or abort, work that a newer run has replaced? */
function dropsStaleWork(callback) {
  let safe = false;
  walk(callback.body, (n) => {
    if (comparesRef(n)) safe = true;
    return !safe;
  });
  // `if (doneRef.current) return; doneRef.current = true;` runs once, so no newer run can lose to it.
  walk(callback.body, (n) => {
    const latch =
      n.type === 'AssignmentExpression' &&
      n.left.type === 'MemberExpression' &&
      n.left.property.name === 'current' &&
      n.right.value === true;
    if (latch) safe = true;
    return !safe && !isFunction(n);
  });
  const cleanups = [];
  const named = new Map();
  walk(callback.body, (n) => {
    if (n.type === 'VariableDeclarator' && n.init && isFunction(n.init)) named.set(n.id.name, n.init);
    if (n.type === 'ReturnStatement' && n.argument) cleanups.push(n.argument);
    return !isFunction(n);
  });
  for (const returned of cleanups) {
    const cleanup = returned.type === 'Identifier' ? named.get(returned.name) : returned;
    if (!cleanup || !isFunction(cleanup)) continue;
    walk(cleanup.body, (n) => {
      if (n.type === 'AssignmentExpression' && n.left.type === 'Identifier') safe = true;
      if (n.type === 'CallExpression' && n.callee.property?.name === 'abort') safe = true;
      return !safe;
    });
  }
  return safe;
}

const guardAsyncEffect = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      race: '{{setter}} runs after a wait, but nothing stops an older run from finishing last and winning. Set `let cancelled = false`, check it after each await, and set it to true in the cleanup. See docs/REACT_EFFECTS.md.',
    },
  },
  create(context) {
    return {
      CallExpression(call) {
        const callback = rerunningEffect(call);
        if (!callback || dropsStaleWork(callback)) return;
        let late = null;
        const scan = (fn, afterWait) => {
          let waited = afterWait;
          walk(fn.body, (n) => {
            if (late) return false;
            if (isFunction(n)) {
              const parent = n.parent;
              const inCall = parent.type === 'CallExpression' && parent.arguments.includes(n);
              const method = inCall ? parent.callee.property?.name : null;
              if (inCall && isTimer(parent.callee.name ?? method)) scan(n, false);
              else scan(n, waited || ['then', 'catch', 'finally'].includes(method));
              return false;
            }
            if (n.type === 'AwaitExpression') waited = true;
            const setter = setterName(n);
            // `setRow(await load())`: the wait is inside the call, so it comes before the set.
            if (setter && (waited || n.arguments.some((x) => x.type === 'AwaitExpression'))) late = { node: n, setter };
            return true;
          });
        };
        scan(callback, false);
        if (late) context.report({ node: late.node, messageId: 'race', data: { setter: late.setter } });
      },
    };
  },
};

/**
 * Resets that are meant: a constant (`''`, `EMPTY_DRAFT`), an updater that can compare first, and
 * `String(n)` in a number box, where the +/- buttons must win over typed text.
 */
const isDeliberate = (value) =>
  value.type === 'Literal' ||
  isFunction(value) ||
  (value.type === 'Identifier' && /^[A-Z][A-Z0-9_]+$/.test(value.name)) ||
  (value.type === 'CallExpression' && value.callee.name === 'String');

const noDraftResetInEffect = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      reset: '{{setter}} in an effect erases what someone is typing whenever the saved value reloads. Use useSyncedDraft (src/shared/hooks/useSyncedDraft.ts), or guard it with an editing or focus check. See docs/REACT_EFFECTS.md.',
    },
  },
  create(context) {
    return {
      CallExpression(call) {
        const callback = rerunningEffect(call);
        if (!callback) return;
        if (/editing|focus|dirty|touched/i.test(context.sourceCode.getText(callback))) return;
        let compares = false;
        walk(callback.body, (n) => {
          if (comparesRef(n)) compares = true;
          return !compares;
        });
        if (compares) return;
        walk(callback.body, (n) => {
          if (isFunction(n)) return false;
          const setter = setterName(n);
          const value = n.arguments?.[0];
          if (setter && /Draft/.test(setter) && value && !isDeliberate(value)) {
            context.report({ node: n, messageId: 'reset', data: { setter } });
          }
          return true;
        });
      },
    };
  },
};

const isIdentifier = (n, name) => n?.type === 'Identifier' && n.name === name;

/** `name`, or `window.name`. Another object's method of that name is its own business. */
const isGlobal = (n, name) =>
  isIdentifier(n, name) ||
  (n?.type === 'MemberExpression' &&
    ['window', 'globalThis', 'self'].includes(n.object.name) &&
    (n.property.name === name || n.property.value === name));

const noFrameInPromise = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      frame: 'A hidden tab fires no frames, so this promise waits until someone comes back. Use afterPaint (src/shared/utils/afterPaint.ts). If waiting is what you want, disable the rule on this line and say why.',
    },
  },
  create(context) {
    /** Does this callback, or the local function it names, settle the promise? */
    const settles = (callback, settlers) => {
      let node = callback;
      if (node?.type === 'Identifier' && !settlers.includes(node.name)) {
        let scope = context.sourceCode.getScope(node);
        while (scope && !scope.set.has(node.name)) scope = scope.upper;
        const def = scope?.set.get(node.name).defs[0];
        node = def?.type === 'Parameter' ? null : def?.node;
      }
      let found = false;
      walk(node, (n) => {
        if (n.type === 'Identifier' && settlers.includes(n.name)) found = true;
        return !found;
      });
      return found;
    };
    return {
      NewExpression(promise) {
        if (!isGlobal(promise.callee, 'Promise')) return;
        const [executor] = promise.arguments;
        if (isGlobal(executor, 'requestAnimationFrame')) context.report({ node: executor, messageId: 'frame' });
        if (!executor || !isFunction(executor)) return;
        const settlers = executor.params.map((p) => p.name);
        walk(executor.body, (n) => {
          if (
            n.type === 'CallExpression' &&
            isGlobal(n.callee, 'requestAnimationFrame') &&
            settles(n.arguments[0], settlers)
          ) {
            context.report({ node: n, messageId: 'frame' });
          }
          return true;
        });
      },
    };
  },
};

export default {
  rules: {
    'no-frame-in-promise': noFrameInPromise,
    'guard-async-effect': guardAsyncEffect,
    'no-draft-reset-in-effect': noDraftResetInEffect,
  },
};
