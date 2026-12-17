-- Quick fix for "You don't have permission to do that" when creating a workspace.
-- Safe to run on its own. (docs/database.sql already includes this change.)
begin;
drop policy if exists workspaces_read on public.workspaces;
create policy workspaces_read on public.workspaces for select to authenticated
  using (owner_id = (select auth.uid()) or public.mantra_has_role(id, 'staff'));
commit;
