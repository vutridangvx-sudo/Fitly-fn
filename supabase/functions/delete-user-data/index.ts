/**
 * File: delete-user-data/index.ts
 * Purpose: GDPR Art.17 — Right to Erasure. Xóa toàn bộ dữ liệu của user khỏi Supabase.
 * Layer: Infrastructure / Privacy
 * Domain: Privacy
 * Deps: SUPABASE_SERVICE_ROLE_KEY (required for storage + auth.admin)
 *
 * Flow:
 * 1. Validate JWT → extract user_id (phải khớp user đang yêu cầu)
 * 2. Xóa tất cả files trong Storage: models/, wardrobe/, results/
 * 3. Xóa records trong DB: wardrobe_items, outfits, user_models, tryon_sessions
 * 4. Xóa profile (cascade nếu có FK)
 * 5. Trả về { success: true, deleted: { storage, db } }
 */

// @ts-ignore
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
// @ts-ignore
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { createCorsHeaders } from '../lib/security_headers.ts'

const STORAGE_BUCKETS = ['user-images'] as const;
const USER_STORAGE_PREFIX_SEGMENTS = ['models', 'wardrobe', 'results'];

// Tables to delete user data from (order matters for FK constraints)
// Assumes ON DELETE CASCADE on profiles FK, but we delete explicitly for safety
const USER_TABLES = [
    'tryon_sessions',
    'outfits',
    'wardrobe_items',
    'user_models',
    'profiles',
] as const;

// @ts-ignore
declare const Deno: any;

serve(async (req: Request) => {
    const origin = req.headers.get('Origin');
    const corsHeaders = createCorsHeaders(origin);

    if (req.method === 'OPTIONS') {
        return new Response('ok', { headers: corsHeaders });
    }

    if (req.method !== 'POST') {
        return new Response(
            JSON.stringify({ error: 'Method not allowed' }),
            { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 405 }
        );
    }

    try {
        // [STEP 1] Validate JWT
        const authHeader = req.headers.get('Authorization');
        if (!authHeader) {
            return new Response(
                JSON.stringify({ error: 'Missing authorization header' }),
                { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 401 }
            );
        }

        const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
        const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
        const supabase = createClient(supabaseUrl, serviceRoleKey, {
            auth: { persistSession: false }
        });

        const token = authHeader.replace('Bearer ', '');
        const { data: { user }, error: authError } = await supabase.auth.getUser(token);

        if (authError || !user) {
            return new Response(
                JSON.stringify({ error: 'Invalid or expired token' }),
                { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 401 }
            );
        }

        const userId = user.id;
        console.log(`[delete-user-data] 🗑️ Starting deletion for user: ${userId}`);

        const deletionLog: Record<string, unknown> = {};

        // [STEP 2] Delete Storage files
        // [Domain:Privacy] STEP 1 — Storage cleanup across all buckets and path prefixes
        const storageResults: Record<string, unknown> = {};
        for (const bucket of STORAGE_BUCKETS) {
            for (const prefix of USER_STORAGE_PREFIX_SEGMENTS) {
                const folderPath = `${userId}/${prefix}`;
                try {
                    // List files in the folder
                    const { data: files, error: listErr } = await supabase.storage
                        .from(bucket)
                        .list(folderPath, { limit: 1000 });

                    if (listErr) {
                        console.warn(`[delete-user-data] List failed ${bucket}/${folderPath}:`, listErr.message);
                        storageResults[`${bucket}/${prefix}`] = { error: listErr.message };
                        continue;
                    }

                    if (!files || files.length === 0) {
                        storageResults[`${bucket}/${prefix}`] = { deleted: 0 };
                        continue;
                    }

                    const filePaths = files.map((f: any) => `${folderPath}/${f.name}`);
                    const { error: removeErr } = await supabase.storage
                        .from(bucket)
                        .remove(filePaths);

                    if (removeErr) {
                        console.warn(`[delete-user-data] Remove failed ${bucket}/${folderPath}:`, removeErr.message);
                        storageResults[`${bucket}/${prefix}`] = { error: removeErr.message };
                    } else {
                        console.log(`[delete-user-data] ✅ Deleted ${filePaths.length} files from ${bucket}/${folderPath}`);
                        storageResults[`${bucket}/${prefix}`] = { deleted: filePaths.length };
                    }
                } catch (storageErr: any) {
                    console.warn(`[delete-user-data] Storage exception ${bucket}/${folderPath}:`, storageErr.message);
                    storageResults[`${bucket}/${prefix}`] = { error: storageErr.message };
                }
            }
        }
        deletionLog.storage = storageResults;

        // [STEP 3] Delete DB records
        // [Domain:Privacy] STEP 2 — DB cleanup in dependency order
        const dbResults: Record<string, unknown> = {};
        for (const table of USER_TABLES) {
            try {
                const { error: deleteErr, count } = await supabase
                    .from(table)
                    .delete({ count: 'exact' })
                    .eq('user_id', userId);

                if (deleteErr) {
                    // Some tables use 'id' as user FK reference — try alternate column
                    if (table === 'profiles') {
                        const { error: deleteErr2, count: count2 } = await supabase
                            .from('profiles')
                            .delete({ count: 'exact' })
                            .eq('id', userId);
                        dbResults[table] = deleteErr2
                            ? { error: deleteErr2.message }
                            : { deleted: count2 ?? 'unknown' };
                    } else {
                        console.warn(`[delete-user-data] DB delete failed ${table}:`, deleteErr.message);
                        dbResults[table] = { error: deleteErr.message };
                    }
                } else {
                    console.log(`[delete-user-data] ✅ Deleted from ${table}: ${count ?? 'unknown'} rows`);
                    dbResults[table] = { deleted: count ?? 'unknown' };
                }
            } catch (dbErr: any) {
                console.warn(`[delete-user-data] DB exception ${table}:`, dbErr.message);
                dbResults[table] = { error: dbErr.message };
            }
        }
        deletionLog.db = dbResults;

        console.log(`[delete-user-data] ✅ Deletion complete for user: ${userId}`, deletionLog);

        return new Response(
            JSON.stringify({ success: true, deleted: deletionLog }),
            { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
        );

    } catch (error: any) {
        console.error('[delete-user-data] Unhandled error:', error);
        return new Response(
            JSON.stringify({ error: 'Internal server error', message: error.message }),
            { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 500 }
        );
    }
});
