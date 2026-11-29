import type { MathNode } from 'mathjs';
import { parseComplexAst } from '../syntax/ast';
import type { MathDocument } from '../syntax/document';
import * as R from './real';
export interface IntervalSyntax {
    root: MathNode;
    literals: ReadonlyMap<string, R.Interval>;
    texts: ReadonlyMap<string, string>;
}
const cache = new WeakMap<MathDocument, IntervalSyntax>();
// Only a numeric lexer: mathjs remains responsible for expression structure.
// Preserve decimal tokens BEFORE mathjs turns them into rounded Number values.
export function readIntervalAst(document: MathDocument): IntervalSyntax {
    const old = cache.get(document);
    if (old)
        return old;
    const literals = new Map<string, R.Interval>(), texts = new Map<string, string>();
    let source = '', i = 0;
    while (i < document.normalized.length) {
        const rest = document.normalized.slice(i), identifier = /^[A-Za-z_][A-Za-z_0-9]*/.exec(rest), number = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(rest);
        if (identifier) {
            if (identifier[0].startsWith('__interval_literal_'))
                throw new R.IntervalFailure('operation', 'unsupported-interval-operation', 'Зарезервированное имя интервального литерала.');
            source += identifier[0];
            i += identifier[0].length;
        }
        else if (number) {
            const key = '__interval_literal_' + literals.size;
            literals.set(key, R.decimal(number[0]));
            texts.set(key, number[0]);
            source += '(' + key + ')';
            i += number[0].length;
        }
        else
            source += document.normalized[i++];
    }
    const value = { root: parseComplexAst(source), literals, texts };
    cache.set(document, value);
    return value;
}
