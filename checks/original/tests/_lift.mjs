/* _lift.mjs — lift a named top-level function out of a source file.
 *
 * Every suite in this repo has its own `grab(name)` that walks the source
 * counting `{` and `}`. That counter is blind to context, so it truncates any
 * function whose body contains a brace inside a regex, a string or a template
 * literal — and the truncation shows up as a SyntaxError from `new Function`,
 * which reads like "the lift is impossible" rather than "the counter is wrong".
 *
 * `parseMermaid` is the case that forced this: its NODE_RE contains
 * `\{\{([^}]*)\}\}`, so the repo's grab returns a fragment ending inside the
 * regex. That is the most likely mechanical reason nothing in the estate had
 * ever covered Pro's Mermaid import (rule 164).
 *
 * This walker skips string literals, template literals (including `${…}`
 * substitutions, which nest), line and block comments, and regex literals.
 * Regex detection uses the standard "what came before" heuristic: a `/` that
 * follows an identifier, `)`, `]` or a number is division, anything else
 * starts a pattern.
 */

export function grabFn(src, name) {
  const head = `function ${name}(`;
  const i = src.indexOf(head);
  if (i < 0) throw new Error(`grabFn: ${name} not found`);
  let j = src.indexOf("{", i + head.length);
  if (j < 0) throw new Error(`grabFn: ${name} has no body`);
  let depth = 0;

  const regexHere = k => {
    let m = k - 1;
    while (m >= 0 && /\s/.test(src[m])) m--;
    if (m < 0) return true;
    return !/[\w$)\]]/.test(src[m]);
  };
  const skipString = k => {                 // k points at the quote
    const q = src[k++];
    while (k < src.length && src[k] !== q) {
      if (src[k] === "\\") k++;
      else if (q === "`" && src[k] === "$" && src[k + 1] === "{") k = skipBraces(k + 1);
      k++;
    }
    return k;
  };
  const skipBraces = k => {                 // k points at the `{` of `${`
    let d = 0;
    while (k < src.length) {
      const c = src[k];
      if (c === "{") d++;
      else if (c === "}") { d--; if (!d) return k; }
      else if (c === '"' || c === "'" || c === "`") k = skipString(k);
      k++;
    }
    return k;
  };

  while (j < src.length) {
    const c = src[j];
    if (c === "{") depth++;
    else if (c === "}") { depth--; if (!depth) return src.slice(i, j + 1); }
    else if (c === '"' || c === "'" || c === "`") j = skipString(j);
    else if (c === "/" && src[j + 1] === "/") { while (j < src.length && src[j] !== "\n") j++; }
    else if (c === "/" && src[j + 1] === "*") { j = src.indexOf("*/", j) + 1; }
    else if (c === "/" && regexHere(j)) {
      j++;
      let cls = false;
      while (j < src.length) {
        if (src[j] === "\\") j++;
        else if (src[j] === "[") cls = true;
        else if (src[j] === "]") cls = false;
        else if (src[j] === "/" && !cls) break;
        else if (src[j] === "\n") break;    // it was division after all
        j++;
      }
    }
    j++;
  }
  throw new Error(`grabFn: unbalanced body for ${name}`);
}

/** Lift a contiguous band of source between two landmarks, `to` exclusive. */
export function grabBand(src, from, to) {
  const i = src.indexOf(from);
  if (i < 0) throw new Error(`grabBand: start landmark not found: ${from}`);
  const j = src.indexOf(to, i + from.length);
  if (j < 0) throw new Error(`grabBand: end landmark not found: ${to}`);
  return src.slice(i, j);
}
