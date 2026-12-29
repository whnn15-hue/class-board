-- 홈 검색에서 제목에 없는 내용(설명, 글, 댓글)까지 찾아요.
-- 전체 보드를 볼 수 있는 선생님(선생님 코드 또는 구글 관리자)에게만 답해요.
-- 돌려주는 것은 보드 주소(slug)뿐이라 글 내용은 밖으로 나가지 않아요.
create or replace function public.search_boards(p_teacher_key text, p_query text)
returns jsonb language plpgsql stable security definer
set search_path = ''
as $$
declare
  q text := lower(trim(coalesce(p_query, '')));
begin
  if not (public.cb_is_teacher(p_teacher_key)
          or (p_teacher_key is null and public.is_google_owner())) then
    raise exception '선생님 코드가 맞지 않아요.' using errcode = '42501';
  end if;
  if length(q) < 2 or length(q) > 100 then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(b.slug)
      from public.boards b
     where strpos(lower(b.title), q) > 0
        or strpos(lower(b.description), q) > 0
        or exists (select 1 from public.posts p
                    where p.board_id = b.id
                      and (strpos(lower(coalesce(p.title, '')), q) > 0
                           or strpos(lower(coalesce(p.body, '')), q) > 0))
        or exists (select 1 from public.comments c
                    where c.board_id = b.id and strpos(lower(c.body), q) > 0)
  ), '[]'::jsonb);
end $$;
revoke execute on function public.search_boards(text, text) from public, anon, authenticated;
grant execute on function public.search_boards(text, text) to anon, authenticated;
