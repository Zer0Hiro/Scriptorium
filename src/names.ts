// A file's name as the user must be able to read it: the ending always last, on the right, whatever
// script the name is in. Left to the bidi rules alone a Hebrew name draws as "pdf.name", and one
// that ends in a digit hides its type inside itself: the user could not tell what the file is.

const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
const [LRI, FSI, PDI] = ['\u2066', '\u2068', '\u2069'];

/** "report.pdf" is "report" and ".pdf". A name with no dot, or only a leading one, has no ending. */
export function splitName(name: string): { base: string; ending: string } {
  const dot = name.lastIndexOf('.');
  return dot > 0 && dot < name.length - 1 ? { base: name.slice(0, dot), ending: name.slice(dot) } : { base: name, ending: '' };
}

/** The name for a sentence set with textContent. A name with no right-to-left letter comes back as it is. */
export function spokenName(name: string): string {
  if (!RTL.test(name)) return name;
  const { base, ending } = splitName(name);
  return `${LRI}${FSI}${base}${PDI}${ending && `${LRI}${ending}${PDI}`}${PDI}`;
}

/** A sentence somebody else wrote round the name: main's errors. */
export const withSpokenName = (sentence: string, name: string): string => (name ? sentence.replaceAll(name, () => spokenName(name)) : sentence);

/** The name as an element. When there is no room the middle gives way and the ending stays. */
export function nameElement(name: string): HTMLSpanElement {
  const { base, ending } = splitName(name);
  const whole = document.createElement('span');
  whole.className = 'file-name';
  whole.dir = 'ltr';
  const first = document.createElement('bdi');
  first.textContent = base;
  whole.append(first);
  if (ending) {
    const last = document.createElement('span');
    last.dir = 'ltr';
    last.textContent = ending;
    whole.append(last);
  }
  return whole;
}
