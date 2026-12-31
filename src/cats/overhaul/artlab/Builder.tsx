import { clashes, everyPick, type Kit, type Traits } from '../furniture/kit/kit';
import type { Tone } from '../furniture/kit/palette';
import { broken, measure, sizeShown, RULES, slack } from '../furniture/kit/rules';
import { Thing } from './Thing';

interface BuilderProps {
  kit: Kit;
  traits: Traits;
  tone?: Tone;
  backdrop: string;
  onChange: (traits: Traits) => void;
  onTone: (tone?: Tone) => void;
}

/** How far past its real range a size can be pushed here, to see where a drawing breaks. */
const PUSH = 0.5;
const TIGHTEST = 3;

export function Builder({ kit, traits, tone, backdrop, onChange, onTone }: BuilderProps) {
  const { picks } = traits;
  const readings = measure(kit.draw(traits, tone), sizeShown(kit));
  const bad = readings.filter(broken);
  const reasons = clashes(kit, picks);
  const range = kit.sizes[picks.size];
  const outside = (['w', 'h'] as const).filter((side) => traits[side] < range[side][0] || traits[side] > range[side][1]);
  const own = tone ?? kit.tones[picks.colour];
  const tight = readings
    .filter((reading) => !broken(reading))
    .map((reading) => ({ reading, room: slack(reading) ?? Infinity }))
    .sort((a, b) => a.room - b.room)
    .slice(0, TIGHTEST);
  const pick = (name: string, option: string) => {
    const next = { ...picks, [name]: option };
    if (name !== 'size') return onChange({ ...traits, picks: next });
    const { w, h } = kit.sizes[option];
    onChange({ picks: next, w: Math.round((w[0] + w[1]) / 2), h: Math.round((h[0] + h[1]) / 2) });
  };
  const paint = (end: 0 | 1, hex: string) =>
    onTone({ ...own, face: end === 0 ? [hex, own.face[1]] : [own.face[0], hex] });

  return (
    <section className="artlab-builder" aria-label={`Build a ${kit.name}`}>
      <div className="artlab-stage" style={{ background: backdrop }}>
        <Thing kit={kit} traits={traits} tone={tone} zoom={1.6} />
        <Thing kit={kit} traits={traits} tone={tone} zoom={0.45} />
      </div>
      <p className="artlab-name">{kit.describe(traits)}</p>

      <div role="status" className="artlab-verdict" data-ok={bad.length + reasons.length === 0}>
        {bad.length + reasons.length === 0 ? (
          <p>
            <strong>Keeps every rule.</strong> Closest: {tight.map(({ reading }) => `${reading.rule} (${reading.what})`).join(', ')}.
          </p>
        ) : (
          <ul>
            {reasons.map((why) => (
              <li key={why}>
                <strong>Never made.</strong> {why}
              </li>
            ))}
            {bad.map(({ rule, what, value }, i) => (
              <li key={i}>
                <strong>
                  {rule} ({what}): {value.toFixed(2)}.
                </strong>{' '}
                {RULES[rule].why}
              </li>
            ))}
          </ul>
        )}
        {outside.length > 0 && <p>Outside the sizes the game makes.</p>}
      </div>

      {Object.entries(kit.options).map(([name, options]) => {
        const total = Object.values(options).reduce((sum, odds) => sum + odds, 0);
        return (
          <label key={name}>
            {name}
            <select value={picks[name]} onChange={(e) => pick(name, e.target.value)}>
              {Object.entries(options).map(([option, odds]) => (
                <option key={option} value={option}>
                  {option} · {Math.max(1, Math.round((odds / total) * 100))}%
                  {clashes(kit, { ...picks, [name]: option }).length > 0 ? ' · clashes' : ''}
                </option>
              ))}
            </select>
          </label>
        );
      })}
      {(['w', 'h'] as const).map((side) => (
        <label key={side}>
          {side === 'w' ? 'width' : 'height'} {Math.round(traits[side])}
          <input
            type="range"
            min={Math.round(range[side][0] * (1 - PUSH))}
            max={Math.round(range[side][1] * (1 + PUSH))}
            value={Math.round(traits[side])}
            onChange={(e) => onChange({ ...traits, [side]: Number(e.target.value) })}
          />
        </label>
      ))}
      <fieldset>
        <legend>Try a colour</legend>
        <label>
          top
          <input type="color" value={own.face[0]} onChange={(e) => paint(0, e.target.value)} />
        </label>
        <label>
          bottom
          <input type="color" value={own.face[1]} onChange={(e) => paint(1, e.target.value)} />
        </label>
        <label>
          print
          <input type="color" value={own.ink} onChange={(e) => onTone({ ...own, ink: e.target.value })} />
        </label>
        <button type="button" disabled={!tone} onClick={() => onTone(undefined)}>
          Undo
        </button>
      </fieldset>
      <p className="artlab-quiet">
        {everyPickCount(kit).toLocaleString()} kinds of {kit.name}, before width and height.
      </p>
    </section>
  );
}

const counts = new Map<Kit, number>();
function everyPickCount(kit: Kit): number {
  const count = counts.get(kit) ?? everyPick(kit).length;
  counts.set(kit, count);
  return count;
}
