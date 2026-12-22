/**
 * Screens that still have their English text in the code, and the catalogue in apps/web/src/i18n that takes
 * it. A file leaves this list when it is converted; every file that is not here is checked, new ones too.
 */
export const PENDING:Record<string,string>={
 'access.tsx':'access.tsx',
 'compare.ts':'conflicts.tsx',
 'conflicts.tsx':'conflicts.tsx',
 'expenses.tsx':'expenses.tsx',
 'money.tsx':'money.tsx',
 'people.tsx':'people.tsx',
 'receipt-draft.ts':'receipts.tsx',
 'receipt-review.tsx':'receipts.tsx',
 'split.tsx':'split.tsx',
 'statements.tsx':'statements.tsx',
 'tokens.tsx':'tokens.tsx',
 'ui.tsx':'app.tsx',
 'use-expense-save.ts':'expenses.tsx',
};
