const { escapeHtml, renderEmailTemplate } = require('../modules/notifications/email-template');

describe('shared email template', () => {
    test('wraps notification content in the Wornora brand layout', () => {
        const html = renderEmailTemplate({
            preheader: 'Order update',
            html: '<h2>Your order is on its way</h2><p>Track your order.</p>',
        });

        expect(html).toContain('<!doctype html>');
        expect(html).toContain('WORNORA');
        expect(html).toContain('by Keerti');
        expect(html).toContain('background-color:#8b1a1a');
        expect(html).toContain('Order update');
        expect(html).toContain('<h2>Your order is on its way</h2>');
        expect(html).toContain('This is an automated message from Wornora.');
    });

    test('escapes untrusted preheader content without altering the email body', () => {
        const html = renderEmailTemplate({
            preheader: '<img src=x onerror=alert(1)>',
            html: '<p>Trusted email content</p>',
        });

        expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
        expect(html).not.toContain('<img src=x onerror=alert(1)>');
        expect(html).toContain('<p>Trusted email content</p>');
        expect(escapeHtml(`'&"<>`)).toBe('&#039;&amp;&quot;&lt;&gt;');
    });
});
