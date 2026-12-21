/**
 * The only values a crash report may carry: standard JavaScript and browser error classes.
 * A name outside this list is text someone chose, so it could be private and becomes "Other".
 */
export const CRASH_CLASSES:readonly string[]=[
 'Error','AggregateError','EvalError','RangeError','ReferenceError','SyntaxError','TypeError','URIError',
 'AbortError','DataCloneError','InvalidStateError','NotAllowedError','NotFoundError','NotSupportedError','QuotaExceededError','SecurityError','TimeoutError',
];
export const crashClass=(name:unknown):string=>typeof name==='string'&&CRASH_CLASSES.includes(name)?name:'Other';
