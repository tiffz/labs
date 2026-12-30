/** Reads a shell command line well enough to judge it. Shared by the rules in this directory. */

/** Index just past the `)` that closes a `$(` whose body starts at `from`. */
function endOfSubstitution(text, from) {
  let depth = 1;
  let i = from;
  for (; i < text.length && depth > 0; i++) {
    if (text[i] === '(') depth += 1;
    else if (text[i] === ')') depth -= 1;
  }
  return i;
}

/**
 * Split a shell command line into simple commands, each a list of unquoted words. Quoted text stays
 * one word, so a commit message that mentions a flag is not mistaken for the flag; text the shell
 * would run (`$(...)`, backticks) is split out as commands of its own and leaves `$()` in the word.
 * A heredoc becomes one word, `<<=` and its body in base64, which only `shellInputs` reads.
 *
 * @returns {string[][]}
 */
export function simpleCommands(source) {
  const text = source
    .replace(
      /(?<!<)<<-?[ \t]*\\?(['"]?)([\w-]+)\1([^\n]*)\n([\s\S]*?\n)??\s*\2\b/g,
      (_, quote, end, rest, body = '') => ` <<=${Buffer.from(body).toString('base64url')} ${rest}\n`,
    )
    .replace(/\\\r?\n/g, ' ');
  const commands = [];
  let words = [];
  let word = null;
  let quoted = false;
  const endWord = () => {
    if (word !== null) words.push(word);
    word = null;
  };
  const endCommand = () => {
    endWord();
    if (words.length > 0) commands.push(words);
    words = [];
  };
  for (let i = 0; i < text.length; ) {
    const c = text[i];
    if (c === '$' && text[i + 1] === '(') {
      const end = endOfSubstitution(text, i + 2);
      commands.push(...simpleCommands(text.slice(i + 2, end - 1)));
      word = `${word ?? ''}$()`;
      i = end;
    } else if (c === '`') {
      const close = text.indexOf('`', i + 1);
      const end = close < 0 ? text.length : close;
      commands.push(...simpleCommands(text.slice(i + 1, end)));
      word = `${word ?? ''}$()`;
      i = end + 1;
    } else if (c === '"') {
      quoted = !quoted;
      word = word ?? '';
      i += 1;
    } else if (c === '\\') {
      word = (word ?? '') + (text[i + 1] ?? '');
      i += 2;
    } else if (quoted) {
      word += c;
      i += 1;
    } else if (c === "'") {
      const close = text.indexOf("'", i + 1);
      const end = close < 0 ? text.length : close;
      word = (word ?? '') + text.slice(i + 1, end);
      i = end + 1;
    } else if (c === '#' && word === null) {
      const end = text.indexOf('\n', i);
      i = end < 0 ? text.length : end;
    } else if (/[;&|\n()]/.test(c) && !(c === '&' && (text[i - 1] === '>' || text[i + 1] === '>'))) {
      endCommand();
      i += 1;
    } else if (/\s/.test(c)) {
      endWord();
      i += 1;
    } else {
      word = (word ?? '') + c;
      i += 1;
    }
  }
  endCommand();
  return commands;
}

/** What a heredoc or `<<<` feeds a command. */
export function shellInputs(args) {
  return args.flatMap((word, i) => {
    if (word.startsWith('<<=')) return [Buffer.from(word.slice(3), 'base64url').toString()];
    return word.startsWith('<<<') ? [word.slice(3) || (args[i + 1] ?? '')] : [];
  });
}

export const ASSIGNMENT = /^[A-Za-z_]\w*=/;
export const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash']);
/** Words that can stand before the program without changing what runs. */
export const PREFIXES = new Set(
  'env export command time nohup exec nice caffeinate if then else elif do while until ! {'.split(' '),
);
