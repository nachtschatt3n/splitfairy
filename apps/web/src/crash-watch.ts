import {runningBuild} from './build.js';
import {reportCrash} from './crash.js';
import {watchErrors} from './trace.js';

/** The first import of main.tsx: from here on every error is seen, also one of a module that is loaded after this one. So nothing
 *  of the app may be imported here that could fail itself. */
let refused:(error:unknown)=>boolean=()=>false;
/** Which errors are refusals with words for people. Known once everything is loaded, and nothing is refused before. */
export const refusals=(is:(error:unknown)=>boolean)=>{refused=is;};
watchErrors(error=>refused(error),runningBuild(),reportCrash);
