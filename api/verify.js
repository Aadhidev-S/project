import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();

  const code = (req.body?.code || '').toString().trim();
  if (!code) return res.status(200).json({ ok: false });

  try {
    const { data, error } = await supabase.rpc('verify_vault_code', {
      input_code: code,
    });
    res.status(200).json({ ok: !error && data === true });
  } catch {
    res.status(200).json({ ok: false });
  }
}
