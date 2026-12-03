/* Twin Bridge — deployment config.
   Fill these in when going live. Leave them empty for demo mode
   (cards only live on this device, see README).

   - supabaseUrl: your Supabase project URL, e.g. "https://xyzcompany.supabase.co"
   - supabaseAnonKey: the ANON / publishable key from Settings -> API.
     The anon key is safe to expose in client-side code — Supabase designed
     it that way, and the database is protected by Row Level Security
     (see supabase/schema.sql). NEVER put the service_role key here. */
window.TWIN_BRIDGE_CONFIG = {
  supabaseUrl: "https://cwhgbeglivufovwmffwr.supabase.co",
  supabaseAnonKey: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImN3aGdiZWdsaXZ1Zm92d21mZndyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYyNzgyNTEsImV4cCI6MjExMTg1NDI1MX0.yxDpfKfCBpmWY2GjYQqWJnI9zTjyXvYZ6g5jVGRWTBg"
};
