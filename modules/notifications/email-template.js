const escapeHtml = (value = '') => String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');

const renderEmailTemplate = ({ html = '', preheader = '' } = {}) => {
    const safePreheader = escapeHtml(preheader || 'A message from Wornora');

    return `<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Wornora</title>
    <style>
        @media only screen and (max-width: 600px) {
            .email-shell { width: 100% !important; }
            .email-content { padding: 28px 22px !important; }
        }
        .email-content h2 {
            margin: 0 0 18px;
            color: #2d2d2d;
            font-family: Georgia, 'Times New Roman', serif;
            font-size: 24px;
            line-height: 1.35;
        }
        .email-content p { margin: 0 0 16px; }
        .email-content a { color: #8b1a1a; font-weight: 600; }
    </style>
</head>
<body style="margin:0; padding:0; background-color:#f5ede3; color:#2d2d2d; font-family:Arial, Helvetica, sans-serif;">
    <div style="display:none; max-height:0; overflow:hidden; opacity:0; color:transparent;">${safePreheader}</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f5ede3;">
        <tr>
            <td align="center" style="padding:36px 16px;">
                <table role="presentation" class="email-shell" width="600" cellspacing="0" cellpadding="0" border="0" style="width:100%; max-width:600px; background-color:#fffdf7; border:1px solid #e8ddd0;">
                    <tr>
                        <td style="padding:24px 32px; background-color:#8b1a1a; border-bottom:3px solid #c9a96e;">
                            <div style="color:#fffdf7; font-family:Georgia, 'Times New Roman', serif; font-size:22px; font-weight:bold; letter-spacing:3px;">WORNORA</div>
                            <div style="margin-top:5px; color:#e8d5a3; font-size:10px; letter-spacing:2px; text-transform:uppercase;">by Keerti</div>
                        </td>
                    </tr>
                    <tr>
                        <td class="email-content" style="padding:36px 40px; color:#423b35; font-size:15px; line-height:1.7;">
                            ${html}
                        </td>
                    </tr>
                    <tr>
                        <td style="padding:18px 32px; border-top:1px solid #e8ddd0; color:#766b62; font-size:12px; line-height:1.6; text-align:center;">
                            This is an automated message from Wornora.<br>
                            &copy; ${new Date().getFullYear()} Wornora
                        </td>
                    </tr>
                </table>
            </td>
        </tr>
    </table>
</body>
</html>`;
};

module.exports = {
    escapeHtml,
    renderEmailTemplate,
};
