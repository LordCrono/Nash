-- NASH — Supabase Free-first: buckets privados de Storage (migração 0003)
-- Storage Free: 1 GB total, arquivo máx. 50 MB. Tetos por bucket abaixo
-- disso; controle de retenção/duplicação fica no Free Resource Manager e
-- nos metadados (library_items/media_assets com sha256).
-- Caminhos: <owner_uid>/... — o primeiro segmento é o que a RLS enxerga.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('beats', 'beats', false, 26214400, array['audio/mpeg']),              -- 25 MB
  ('fotos', 'fotos', false, 15728640, array['image/png', 'image/jpeg', 'image/webp']), -- 15 MB
  ('studio', 'studio', false, 52428800, array[                            -- 50 MB (teto Free)
    'image/png', 'image/jpeg', 'image/webp',
    'audio/mpeg', 'audio/wav', 'video/mp4', 'application/json'
  ])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Policies em storage.objects: authenticated só no próprio prefixo.
-- anon: nenhuma policy (sem acesso). Signed URLs exigem SELECT (leitura)
-- ou INSERT (upload) — TTL curto obrigatório no cliente.

drop policy if exists nash_storage_select_own on storage.objects;
create policy nash_storage_select_own
  on storage.objects for select to authenticated
  using (
    bucket_id in ('beats', 'fotos', 'studio')
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists nash_storage_insert_own on storage.objects;
create policy nash_storage_insert_own
  on storage.objects for insert to authenticated
  with check (
    bucket_id in ('beats', 'fotos', 'studio')
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists nash_storage_update_own on storage.objects;
create policy nash_storage_update_own
  on storage.objects for update to authenticated
  using (
    bucket_id in ('beats', 'fotos', 'studio')
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id in ('beats', 'fotos', 'studio')
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists nash_storage_delete_own on storage.objects;
create policy nash_storage_delete_own
  on storage.objects for delete to authenticated
  using (
    bucket_id in ('beats', 'fotos', 'studio')
    and (storage.foldername(name))[1] = auth.uid()::text
  );
