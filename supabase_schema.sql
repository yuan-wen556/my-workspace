-- ============================================================
-- 个人工作台 Supabase 云端建表脚本
-- 使用方法：打开 Supabase 控制台 -> SQL Editor -> 新建查询 -> 粘贴全部内容 -> Run
-- ============================================================

-- 1. 代办事项表
create table if not exists public.todos (
    id uuid primary key default gen_random_uuid(),
    title text not null,
    completed boolean not null default false,
    priority text not null default 'normal',   -- normal | important | urgent
    due_date date,
    created_at timestamptz not null default now()
);

-- 2. 灵感记事表
create table if not exists public.notes (
    id uuid primary key default gen_random_uuid(),
    title text,
    content text,
    created_at timestamptz not null default now()
);

-- 3. 随手记账表
create table if not exists public.expenses (
    id uuid primary key default gen_random_uuid(),
    amount numeric(12, 2) not null,
    type text not null default 'expense',      -- expense | income
    description text,
    created_at timestamptz not null default now()
);

-- 开启行级安全（RLS），并允许匿名 publishable key 读写
alter table public.todos enable row level security;
alter table public.notes enable row level security;
alter table public.expenses enable row level security;

drop policy if exists "anon_all_todos" on public.todos;
create policy "anon_all_todos" on public.todos
    for all to anon using (true) with check (true);

drop policy if exists "anon_all_notes" on public.notes;
create policy "anon_all_notes" on public.notes
    for all to anon using (true) with check (true);

drop policy if exists "anon_all_expenses" on public.expenses;
create policy "anon_all_expenses" on public.expenses
    for all to anon using (true) with check (true);

-- 给匿名角色（publishable key）授予表的读写权限
grant usage on schema public to anon;
grant select, insert, update, delete on public.todos to anon;
grant select, insert, update, delete on public.notes to anon;
grant select, insert, update, delete on public.expenses to anon;

-- 让 PostgREST 立即刷新 schema 缓存
notify pgrst, 'reload schema';
