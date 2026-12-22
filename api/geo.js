const BOT_REGEX =
  /bot|crawl|spider|slurp|lighthouse|headless|whatsapp|facebookexternalhit|linkedinbot|twitterbot|discordbot|telegrambot|slackbot|pingdom|uptime|curl|wget|python|postman|vercel/i;

function decodeHeader(value) {
  if (!value || typeof value !== 'string') return null;
  try {
    return decodeURIComponent(value).trim() || null;
  } catch {
    return value.trim() || null;
  }
}

module.exports = function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  const ua = String(req.headers['user-agent'] || '');
  const isBot = !ua || BOT_REGEX.test(ua);

  const country = decodeHeader(req.headers['x-vercel-ip-country']);
  const region = decodeHeader(req.headers['x-vercel-ip-country-region']);
  const city = decodeHeader(req.headers['x-vercel-ip-city']);

  res.status(200).json({
    country,
    region,
    city,
    isBot
  });
};
