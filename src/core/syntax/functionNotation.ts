// Consume complete powers and balanced arguments, rather than rewriting with a
// regex that cannot distinguish sin(x²) from sin²(x) or nested parentheses.
export function normalizeFunctionNotation(source: string, functions:Readonly<Record<string,unknown>>,wrapExplicit=true): string {
  const tokens = source.match(/[a-zA-Z][a-zA-Z0-9_]*|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|<=|>=|==|!=|[^\s]/g) ?? [];
  let i = 0;
  const ambiguous = () => new Error('Проверьте скобки; укажите аргумент функции в скобках, например sin(2x) или sin(x^2).');
  function atom(): string {
    const token = tokens[i++];
    if (!token) throw ambiguous();
    if (token === '(') {
      let content = '';
      while (i < tokens.length && tokens[i] !== ')') content += ' ' + next();
      if (tokens[i++] !== ')') throw ambiguous();
      return '(' + content + ')';
    }
    if (Object.hasOwn(functions, token)) {
      let exponent = '';
      if (tokens[i] === '^') { i++; exponent = power(); }
      const explicit = tokens[i] === '(';
      if (exponent && !explicit) throw ambiguous();
      if (!explicit && !/^(?:[a-zA-Z]|\d|\.)/.test(tokens[i] ?? '')) throw ambiguous();
      const argument = explicit ? atom() : power();
      if (!explicit && tokens[i] && !['+', '-', '*', '/', '^', ')'].includes(tokens[i])) throw ambiguous();
      const call = token + (explicit&&!wrapExplicit?argument:'(' + argument + ')');
      return exponent ? '(' + call + ')^(' + exponent + ')' : call;
    }
    return token;
  }
  function power(): string {
    let value = atom();
    if (tokens[i] === '^') { i++; value += '^' + power(); }
    return value;
  }
  function next(): string { return atom(); }
  let result = '';
  while (i < tokens.length) result += ' ' + next();
  return result;
}
