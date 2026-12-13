import {it,expect,afterEach} from 'vitest';
import {activate} from '../apps/web/src/i18n.js';
import {ApiError,errorMessage} from '../apps/web/src/api.js';
import {classifyFailure} from '../apps/web/src/offline.js';

afterEach(()=>activate('en'));
it('translates known API messages without changing sync classification, authorization or saved error identity',()=>{
 activate('de');
 const rejected=new ApiError('Access denied',403,true);
 expect(rejected.message).toBe('Zugriff verweigert');
 expect(rejected.tripDenied).toBe(true);
 expect(classifyFailure(rejected)).toBe('rejected');
 expect(classifyFailure(new ApiError('This item changed on another device',409))).toBe('conflict');
 expect(new ApiError('Unexpected server response. Reconnect and try again.',503).message).toContain('Server');
 expect(new ApiError('Too many requests',429).message).toContain('Anfragen');
 expect(errorMessage('Settle up first: 1 repayment is still open')).toContain('1 Rückzahlung ist');
 expect(errorMessage('Settle up first: 3 repayments are still open')).toContain('3 Rückzahlungen sind');
 expect(errorMessage('Up to 12 photos each')).toContain('12 Fotos');
 expect(new ApiError('[validation error]',400,false,'INVALID_INPUT').message).toContain('Eingaben');
 expect(errorMessage('Unknown {name}')).toBe('Unknown {name}');
 expect(errorMessage('constructor')).toBe('constructor');
 activate('en');
 expect(errorMessage(rejected.source)).toBe('Access denied');
 expect(errorMessage('Settle up first: 1 repayment is still open')).toBe('Settle up first: 1 repayment is still open');
});
