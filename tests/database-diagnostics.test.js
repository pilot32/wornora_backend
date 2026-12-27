const { describeDatabaseError } = require('../utils/database');

describe('database diagnostics', () => {
    test('reports nested TLS failure instead of the generic Atlas access-list suggestion', () => {
        const error = { reason: { servers: new Map([['host', {
            error: { cause: { code: 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' } },
        }]]) } };
        expect(describeDatabaseError(error)).toContain('--use-system-ca');
        expect(describeDatabaseError(error)).toContain('Do not disable TLS');
    });
    test('does not print database credentials from an error message', () => {
        expect(describeDatabaseError({ message: 'mongodb://private:secret@host/database' }))
            .not.toMatch(/private|secret/);
    });
    test('distinguishes authentication failure', () => {
        expect(describeDatabaseError({ code: 18 })).toContain('authentication failed');
    });
});
