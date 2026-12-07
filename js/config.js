/* =========================================================================
   Lifelogs — cloud sync configuration
   Fill these in to enable accounts + sync across devices (see README.md).
   Leave them empty to use Lifelogs fully offline on a single device.

   Both values are designed to be public (they ship to every browser).
   Your data is protected by Row Level Security in supabase/schema.sql,
   so each account can only ever read and write its own rows.
   NEVER put the "service_role" / secret key here.
   ========================================================================= */
window.PULSE_CONFIG = {
  // Supabase Dashboard → Project Settings → API → Project URL
  supabaseUrl: 'https://uspmnftalvpjjfexnccc.supabase.co',            // e.g. 'https://abcdefghijkl.supabase.co'

  // Supabase Dashboard → Project Settings → API Keys → Publishable key (or legacy "anon" key)
  supabaseKey: 'sb_publishable_x5u_aJSSIsEvys606-GFCg_j6MiDFkq',            // e.g. 'sb_publishable_...' or 'eyJhbGciOi...'

  // Set to true after enabling Google under Authentication → Sign In / Providers
  googleSignIn: true,
};
