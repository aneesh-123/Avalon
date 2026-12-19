/**
 * open-feedback.js — Opens feedback sealed by server/factory.js, for the
 * ingester workflow. Reads the event's client_payload JSON on stdin, prints
 * the feedback as JSON (with "words") on stdout. Needs FACTORY_FEEDBACK_KEY.
 *
 * The words stay inside the runner: the workflow writes them to a file for
 * the ingester and never prints them, because Actions logs are public.
 */
const crypto = require('crypto');

let input = '';
process.stdin.on('data', d => { input += d; });
process.stdin.on('end', () => {
  const p = JSON.parse(input || '{}');
  let words = '';
  try {
    const key = crypto.createHash('sha256').update(process.env.FACTORY_FEEDBACK_KEY || '').digest();
    const buf = Buffer.from(p.sealed || '', 'base64');
    const d = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12));
    d.setAuthTag(buf.subarray(12, 28));
    words = JSON.parse(Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8')).message || '';
  } catch {
    console.error('Could not open the feedback (is FACTORY_FEEDBACK_KEY the same in Render and GitHub?)');
    process.exit(1);
  }
  const s = v => (typeof v === 'string' ? v : '');
  console.log(JSON.stringify({
    id: s(p.id).replace(/[^0-9a-f]/g, ''), from: p.from === 'owner' ? 'owner' : 'player',
    game_screen: s(p.game), rating: s(p.rating), device: s(p.device), words: String(words).slice(0, 4000),
  }));
});
