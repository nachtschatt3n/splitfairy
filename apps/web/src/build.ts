/** The app bundle this page runs, e.g. "/assets/index-AbC123.js". Without an import, because the errors of the start are named by it too. */
export const running=()=>{const src=document.querySelector<HTMLScriptElement>('script[type=module][src*="/assets/index-"]')?.src;return src?new URL(src).pathname:null;};
/** The same as a short name to read out, or null in development. */
export const runningBuild=()=>running()?.match(/index-([\w-]+)\.js$/)?.[1]??null;
