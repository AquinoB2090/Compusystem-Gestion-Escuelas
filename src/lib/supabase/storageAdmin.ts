import { createClient } from '@supabase/supabase-js';

export function createStorageAdminClient(){
  const url=process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key=process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(!url||!key)throw new Error('Falta configurar la clave secreta de Supabase en el servidor.');
  return createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false}});
}
