import type {Page} from '@playwright/test';
/** Until every dialog is closed and its step back in history has landed. A page load that begins before that is cut off
 *  by the step back: "net::ERR_ABORTED; maybe frame was detached?". */
export const settled=(page:Page)=>page.waitForFunction(()=>!document.querySelector('[role=dialog]')&&!history.state?.sheet);
