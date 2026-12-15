// 우리 보드 MCP 도구들. 데이터베이스(Postgres)에 바로 연결해서 일해요.
// 여기서 바꾼 내용도 데이터베이스 트리거가 실시간으로 모든 화면에 보내요.

// deno-lint-ignore no-explicit-any
type Sql = any;

const LAYOUTS = ['wall', 'grid', 'stream', 'columns', 'canvas', 'timeline', 'rows', 'map', 'table'];
const SECTIONED = ['columns', 'rows'];
const COLORS = ['white', 'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'gray'];
const BACKGROUNDS = [
  'sky', 'peach', 'mint', 'lavender', 'sunset', 'ocean', 'candy', 'lemon',
  'cream', 'paper', 'cork', 'gray', 'chalk', 'night', 'forest', 'galaxy',
];
const MCP_AUTHOR_HASH = 'mcp'; // 화면의 어떤 참가자와도 겹치지 않는 표시

export class ToolError extends Error {}

function boardLink(siteUrl: string, slug: string, adminKey?: string) {
  if (!siteUrl) return null;
  return `${siteUrl.replace(/\/+$/, '')}/#/b/${slug}${adminKey ? `?k=${adminKey}` : ''}`;
}

function slugFrom(input: unknown): string {
  const s = String(input ?? '').trim();
  const m = s.match(/#\/b\/([\w-]+)/) || s.match(/^([\w-]{4,})$/);
  if (!m) throw new ToolError(`보드를 알아볼 수 없어요: "${s}". list_boards로 slug를 확인해 주세요.`);
  return m[1];
}

async function findBoard(sql: Sql, input: unknown) {
  const slug = slugFrom(input);
  const [b] = await sql`select * from public.boards where slug = ${slug}`;
  if (!b) throw new ToolError(`'${slug}' 보드가 없어요. list_boards로 확인해 주세요.`);
  return b;
}

async function resolveSection(sql: Sql, boardId: string, section: unknown, create: boolean) {
  if (section == null || section === '') return null;
  const s = String(section).trim();
  const [byId] = /^[0-9a-f-]{36}$/i.test(s)
    ? await sql`select id from public.sections where id = ${s} and board_id = ${boardId}`
    : [];
  if (byId) return byId.id;
  const [byTitle] = await sql`
    select id from public.sections where board_id = ${boardId} and lower(title) = lower(${s})
    order by position limit 1`;
  if (byTitle) return byTitle.id;
  if (!create) throw new ToolError(`'${s}' 섹션이 없어요.`);
  const [row] = await sql`
    insert into public.sections (board_id, title, position)
    values (${boardId}, ${s.slice(0, 200)},
            (select coalesce(max(position), 0) + 1 from public.sections where board_id = ${boardId}))
    returning id`;
  return row.id;
}

function attachmentFrom(p: Record<string, unknown>) {
  const image = String(p.image_url ?? '').trim();
  const link = String(p.link ?? '').trim();
  if (image) {
    if (!/^https?:\/\//i.test(image)) throw new ToolError('image_url은 http(s) 주소여야 해요.');
    return { type: 'image', url: image, name: '' };
  }
  if (Array.isArray(p.poll_options) && p.poll_options.length) {
    const options = p.poll_options.map((o: unknown) => String(o).trim().slice(0, 100)).filter(Boolean).slice(0, 8);
    if (options.length < 2) throw new ToolError('투표 보기(poll_options)는 2개 이상이어야 해요.');
    return { type: 'poll', question: String(p.poll_question ?? '').slice(0, 300), options, multi: false };
  }
  if (link) {
    if (!/^https?:\/\//i.test(link)) throw new ToolError('link는 http(s) 주소여야 해요.');
    const yt = /(youtube\.com|youtu\.be)\//i.test(link);
    return { type: yt ? 'video' : 'link', url: link, name: String(p.link_title ?? '').slice(0, 200) };
  }
  return null;
}

function whenOf(v: unknown) {
  if (v === null || v === undefined || v === '') return null;
  const d = new Date(String(v));
  if (isNaN(d.getTime())) throw new ToolError('publish_at은 날짜와 시각이어야 해요. 예: 2026-03-02T09:00:00+09:00');
  return d.toISOString();
}
const latOf = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v) >= -90 && Number(v) <= 90 ? Number(v) : null);
const lngOf = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v) >= -180 && Number(v) <= 180 ? Number(v) : null);

function cleanSettings(input: Record<string, unknown> = {}) {
  const out: Record<string, unknown> = {};
  if (input.background !== undefined) {
    if (!BACKGROUNDS.includes(String(input.background))) throw new ToolError(`배경은 ${BACKGROUNDS.join(', ')} 중 하나예요.`);
    out.background = String(input.background);
  }
  if (input.font !== undefined) {
    if (!['sans', 'serif', 'hand', 'mono'].includes(String(input.font))) throw new ToolError('글꼴은 sans, serif, hand, mono 중 하나예요.');
    out.font = String(input.font);
  }
  if (input.reactions !== undefined) {
    if (!['like', 'vote', 'star', 'grade', 'none'].includes(String(input.reactions))) throw new ToolError('반응은 like, vote, star, grade, none 중 하나예요.');
    out.reactions = String(input.reactions);
  }
  if (input.sort !== undefined) {
    if (!['new', 'old', 'popular'].includes(String(input.sort))) throw new ToolError('정렬은 new, old, popular 중 하나예요.');
    out.sort = String(input.sort);
  }
  for (const k of ['comments', 'approval', 'locked', 'showAuthor', 'useSections', 'loginRequired', 'frozen', 'filter', 'showTime']) {
    if (input[k] !== undefined) out[k] = Boolean(input[k]);
  }
  return out;
}

const boardProps = {
  background: { type: 'string', enum: BACKGROUNDS, description: '배경. 어두운 배경: chalk, night, forest, galaxy' },
  font: { type: 'string', enum: ['sans', 'serif', 'hand', 'mono'], description: '글꼴: 기본, 명조, 손글씨, 고정폭' },
  reactions: { type: 'string', enum: ['like', 'vote', 'star', 'grade', 'none'], description: '반응: 좋아요, 찬반, 별점, 점수(선생님만 0~100점), 없음' },
  comments: { type: 'boolean', description: '댓글 허용' },
  approval: { type: 'boolean', description: '학생 글을 선생님이 승인해야 공개' },
  locked: { type: 'boolean', description: '글쓰기 잠금(선생님만 글쓰기)' },
  showAuthor: { type: 'boolean', description: '작성자 이름 보이기' },
  sort: { type: 'string', enum: ['new', 'old', 'popular'], description: '담벼락, 그리드, 스트림의 글 순서 (popular: 인기순)' },
  useSections: { type: 'boolean', description: '담벼락, 그리드, 스트림에서도 섹션별로 묶어 보이기' },
  loginRequired: { type: 'boolean', description: '구글 로그인한 사람만 글, 댓글, 반응, 투표 가능' },
  frozen: { type: 'boolean', description: '보드 얼리기: 아무도 더하거나 바꿀 수 없고 보기만 가능' },
  filter: { type: 'boolean', description: '나쁜 말 거르기 (기본 켜짐)' },
  showTime: { type: 'boolean', description: '카드에 쓴 시간 보이기' },
};

const postProps = {
  title: { type: 'string', description: '제목' },
  body: { type: 'string', description: '내용 (줄바꿈 가능, 5000자까지)' },
  section: { type: 'string', description: '섹션 이름이나 id. 없는 이름이면 새로 만들어요.' },
  color: { type: 'string', enum: COLORS, description: '카드 색' },
  link: { type: 'string', description: '첨부할 링크 (유튜브 링크는 동영상으로 보여요)' },
  link_title: { type: 'string', description: '링크에 보일 이름 (선택)' },
  image_url: { type: 'string', description: '첨부할 사진 주소 (https)' },
  author_name: { type: 'string', description: '작성자 이름. 비우면 "선생님"' },
  poll_question: { type: 'string', description: '투표 질문 (poll_options와 함께)' },
  poll_options: { type: 'array', items: { type: 'string' }, description: '투표 보기 2~8개. 주면 글에 투표가 붙어요.' },
  pinned: { type: 'boolean', description: '맨 위에 고정' },
  publish_at: { type: 'string', description: '예약 공개 시각 (ISO 8601, 예: 2026-03-02T09:00:00+09:00). 그때까지 학생에게 안 보여요.' },
  place: { type: 'string', description: '장소 이름 (지도 레이아웃)' },
  lat: { type: 'number', description: '위도 (지도 레이아웃)' },
  lng: { type: 'number', description: '경도 (지도 레이아웃)' },
};

export const TOOLS = [
  {
    name: 'list_boards',
    description: '우리 보드의 보드 목록을 보여 줘요. 각 보드의 slug, 제목, 레이아웃, 글 수, 링크가 나와요.',
    inputSchema: { type: 'object', properties: { query: { type: 'string', description: '제목에 들어간 말로 찾기 (선택)' } } },
    annotations: { readOnlyHint: true, title: '보드 목록' },
  },
  {
    name: 'get_board',
    description: '보드 하나의 설정, 섹션, 글(승인 대기 포함), 댓글 수를 자세히 봐요. 글을 고치거나 지우기 전에 id를 확인할 때 써요.',
    inputSchema: {
      type: 'object',
      properties: { board: { type: 'string', description: '보드 slug나 보드 주소' } },
      required: ['board'],
    },
    annotations: { readOnlyHint: true, title: '보드 보기' },
  },
  {
    name: 'create_board',
    description:
      '새 보드를 만들어요. 레이아웃: wall(담벼락), grid(그리드), stream(스트림), columns(칸 나누기, 섹션별 세로 칸), rows(행 나누기, 섹션별 가로줄), canvas(자유 배치), timeline(타임라인), map(지도, 글마다 위치), table(표). 참여 링크와 관리자 링크를 돌려줘요. 관리자 링크는 학생에게 주면 안 돼요.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        description: { type: 'string' },
        icon: { type: 'string', description: '이모지 하나' },
        layout: { type: 'string', enum: LAYOUTS },
        sections: { type: 'array', items: { type: 'string' }, description: '처음 만들 섹션 이름들 (columns에서 칸이 돼요)' },
        settings: { type: 'object', properties: boardProps },
      },
      required: ['title'],
    },
    annotations: { title: '보드 만들기' },
  },
  {
    name: 'update_board',
    description: '보드 제목, 설명, 아이콘, 레이아웃, 설정(배경, 반응, 댓글, 승인, 잠금 등)을 바꿔요. 반응 종류를 바꾸면 기존 반응은 지워져요.',
    inputSchema: {
      type: 'object',
      properties: {
        board: { type: 'string' },
        title: { type: 'string' },
        description: { type: 'string' },
        icon: { type: 'string' },
        layout: { type: 'string', enum: LAYOUTS },
        settings: { type: 'object', properties: boardProps },
      },
      required: ['board'],
    },
    annotations: { title: '보드 설정 바꾸기' },
  },
  {
    name: 'manage_sections',
    description: '섹션을 추가(add), 이름 바꾸기(rename), 지우기(delete) 해요. 섹션을 지우면 그 안의 글도 지워져요.',
    inputSchema: {
      type: 'object',
      properties: {
        board: { type: 'string' },
        action: { type: 'string', enum: ['add', 'rename', 'delete'] },
        titles: { type: 'array', items: { type: 'string' }, description: 'add: 추가할 섹션 이름들' },
        section: { type: 'string', description: 'rename, delete: 섹션 이름이나 id' },
        new_title: { type: 'string', description: 'rename: 새 이름' },
      },
      required: ['board', 'action'],
    },
    annotations: { title: '섹션 관리', destructiveHint: true },
  },
  {
    name: 'add_posts',
    description: '보드에 글을 한 번에 여러 개 올려요 (최대 100개). 선생님 글로 올라가고 바로 공개돼요. 모든 화면에 실시간으로 떠요.',
    inputSchema: {
      type: 'object',
      properties: {
        board: { type: 'string' },
        posts: { type: 'array', items: { type: 'object', properties: postProps }, minItems: 1, maxItems: 100 },
      },
      required: ['board', 'posts'],
    },
    annotations: { title: '글 올리기' },
  },
  {
    name: 'update_post',
    description: '글 하나를 고쳐요: 제목, 내용, 색, 섹션 옮기기, 첨부, 투표, 위치, 고정, 예약, 승인(approved)/숨기기, 점수(grade, 보드 반응이 grade일 때).',
    inputSchema: {
      type: 'object',
      properties: {
        post_id: { type: 'string' },
        ...postProps,
        approved: { type: 'boolean', description: 'true: 승인해서 공개, false: 숨기기' },
        remove_attachment: { type: 'boolean' },
        grade: { type: 'number', description: '점수 0~100 (0이면 점수 지우기). 보드 반응이 grade일 때만.' },
      },
      required: ['post_id'],
    },
    annotations: { title: '글 고치기' },
  },
  {
    name: 'approve_posts',
    description: '승인 대기 중인 글을 승인해요. post_ids를 주거나, all을 true로 하면 그 보드의 대기 글을 모두 승인해요.',
    inputSchema: {
      type: 'object',
      properties: {
        board: { type: 'string' },
        post_ids: { type: 'array', items: { type: 'string' } },
        all: { type: 'boolean' },
      },
      required: ['board'],
    },
    annotations: { title: '글 승인' },
  },
  {
    name: 'delete_posts',
    description: '글을 지워요 (댓글도 함께). 되돌릴 수 없어요.',
    inputSchema: {
      type: 'object',
      properties: { post_ids: { type: 'array', items: { type: 'string' }, minItems: 1 } },
      required: ['post_ids'],
    },
    annotations: { title: '글 지우기', destructiveHint: true },
  },
  {
    name: 'remake_board',
    description: '보드를 복제(리메이크)해요. 설정, 배경, 섹션을 복사하고, with_posts가 true면 공개된 글도 복사해요. 새 보드의 참여 링크와 관리자 링크를 돌려줘요.',
    inputSchema: {
      type: 'object',
      properties: {
        board: { type: 'string' },
        title: { type: 'string', description: '새 보드 제목 (비우면 "원래 제목 (복사본)")' },
        with_posts: { type: 'boolean' },
      },
      required: ['board'],
    },
    annotations: { title: '보드 복제' },
  },
  {
    name: 'add_comment',
    description: '글에 댓글을 달아요 (선생님 피드백 등).',
    inputSchema: {
      type: 'object',
      properties: {
        post_id: { type: 'string' },
        body: { type: 'string' },
        author_name: { type: 'string', description: '비우면 "선생님"' },
      },
      required: ['post_id', 'body'],
    },
    annotations: { title: '댓글 달기' },
  },
  {
    name: 'export_board',
    description: '보드의 모든 글과 댓글을 마크다운 글로 가져와요. 내용 요약, 분석, 피드백을 쓸 때 써요.',
    inputSchema: {
      type: 'object',
      properties: {
        board: { type: 'string' },
        include_pending: { type: 'boolean', description: '승인 대기 글도 넣기' },
      },
      required: ['board'],
    },
    annotations: { readOnlyHint: true, title: '보드 내보내기' },
  },
];

// deno-lint-ignore no-explicit-any
type Args = Record<string, any>;

export async function callTool(sql: Sql, siteUrl: string, name: string, args: Args = {}): Promise<unknown> {
  switch (name) {
    case 'list_boards': {
      const q = String(args.query ?? '').trim();
      const rows = await sql`
        select b.slug, b.title, b.icon, b.layout, b.created_at,
               (select count(*)::int from public.posts p where p.board_id = b.id and p.approved) as posts,
               (select count(*)::int from public.posts p where p.board_id = b.id and not p.approved) as pending
          from public.boards b
         where ${q} = '' or b.title ilike ${'%' + q + '%'}
         order by b.created_at desc
         limit 100`;
      return rows.map((r: Args) => ({ ...r, link: boardLink(siteUrl, r.slug) }));
    }

    case 'get_board': {
      const b = await findBoard(sql, args.board);
      const sections = await sql`
        select id, title, position from public.sections where board_id = ${b.id} order by position`;
      const posts = await sql`
        select p.id, s.title as section, p.title, p.body, p.attachment, p.color, p.author_name, p.approved,
               p.reactions, p.created_at, p.pinned, p.publish_at, p.place, p.lat, p.lng, p.poll_counts, p.connect_to,
               (select count(*)::int from public.comments c where c.post_id = p.id) as comments
          from public.posts p left join public.sections s on s.id = p.section_id
         where p.board_id = ${b.id}
         order by p.pinned desc, p.created_at
         limit 300`;
      return {
        slug: b.slug,
        title: b.title,
        description: b.description,
        icon: b.icon,
        layout: b.layout,
        settings: b.settings,
        link: boardLink(siteUrl, b.slug),
        sections,
        posts,
      };
    }

    case 'create_board': {
      const layout = LAYOUTS.includes(args.layout) ? args.layout : 'wall';
      const settings = {
        background: 'sky', font: 'sans', reactions: 'like', comments: true, approval: false, locked: false,
        showAuthor: true, sort: ['columns', 'timeline', 'canvas', 'rows', 'map', 'table'].includes(layout) ? 'old' : 'new', useSections: false,
        filter: true, showTime: true,
        ...cleanSettings(args.settings),
      };
      const [{ r }] = await sql`
        select public.create_board(${String(args.title ?? '')}, ${layout}, ${String(args.icon ?? '📌')},
                                   ${String(args.description ?? '')}, ${sql.json(settings)}) as r`;
      const sections: string[] = Array.isArray(args.sections) ? args.sections.map(String).filter(Boolean) : [];
      if (sections.length) {
        await sql`delete from public.sections where board_id = ${r.board.id}`;
        let i = 1;
        for (const t of sections.slice(0, 50)) {
          await sql`insert into public.sections (board_id, title, position) values (${r.board.id}, ${t.slice(0, 200)}, ${i++})`;
        }
      }
      return {
        slug: r.slug,
        title: r.board.title,
        layout,
        link: boardLink(siteUrl, r.slug),
        admin_link: boardLink(siteUrl, r.slug, r.admin_key),
        note: siteUrl
          ? '참여 링크는 학생과 참가자에게, 관리자 링크는 선생님만 쓰세요.'
          : 'SITE_URL이 설정되지 않아 링크를 만들 수 없어요. slug로 접속해 주세요.',
      };
    }

    case 'update_board': {
      const b = await findBoard(sql, args.board);
      const patch = cleanSettings(args.settings);
      const oldRx = b.settings?.reactions ?? 'like';
      const layout = LAYOUTS.includes(args.layout) ? args.layout : b.layout;
      const [row] = await sql`
        update public.boards set
          title = ${args.title !== undefined && String(args.title).trim() ? String(args.title).slice(0, 200) : b.title},
          description = ${args.description !== undefined ? String(args.description).slice(0, 1000) : b.description},
          icon = ${args.icon !== undefined && String(args.icon).trim() ? String(args.icon).slice(0, 16) : b.icon},
          layout = ${layout},
          settings = settings || ${sql.json(patch)}
        where id = ${b.id}
        returning slug, title, description, icon, layout, settings`;
      if ((row.settings?.reactions ?? 'like') !== oldRx) {
        await sql`delete from public.reactions r using public.posts p where p.id = r.post_id and p.board_id = ${b.id}`;
        await sql`update public.posts set reactions = '{"count":0,"sum":0,"up":0,"down":0}'::jsonb where board_id = ${b.id}`;
      }
      if (SECTIONED.includes(layout)) {
        const [{ n }] = await sql`select count(*)::int as n from public.sections where board_id = ${b.id}`;
        if (!n) await sql`insert into public.sections (board_id, title, position) values (${b.id}, '섹션 1', 1)`;
      }
      return { ...row, link: boardLink(siteUrl, row.slug) };
    }

    case 'manage_sections': {
      const b = await findBoard(sql, args.board);
      if (args.action === 'add') {
        const titles: string[] = (args.titles ?? []).map(String).filter(Boolean);
        if (!titles.length) throw new ToolError('추가할 섹션 이름(titles)을 주세요.');
        for (const t of titles.slice(0, 50)) await resolveSection(sql, b.id, t, true);
      } else if (args.action === 'rename') {
        const id = await resolveSection(sql, b.id, args.section, false);
        if (!String(args.new_title ?? '').trim()) throw new ToolError('new_title을 주세요.');
        await sql`update public.sections set title = ${String(args.new_title).slice(0, 200)} where id = ${id}`;
      } else if (args.action === 'delete') {
        const id = await resolveSection(sql, b.id, args.section, false);
        await sql`delete from public.posts where section_id = ${id}`;
        await sql`delete from public.sections where id = ${id}`;
      } else {
        throw new ToolError('action은 add, rename, delete 중 하나예요.');
      }
      return await sql`select id, title, position from public.sections where board_id = ${b.id} order by position`;
    }

    case 'add_posts': {
      const b = await findBoard(sql, args.board);
      const posts: Args[] = Array.isArray(args.posts) ? args.posts.slice(0, 100) : [];
      if (!posts.length) throw new ToolError('올릴 글(posts)을 주세요.');
      const created = [];
      let i = 0;
      for (const p of posts) {
        const att = attachmentFrom(p);
        if (!String(p.title ?? '').trim() && !String(p.body ?? '').trim() && !att) continue;
        let sectionId = await resolveSection(sql, b.id, p.section, true);
        if (!sectionId && SECTIONED.includes(b.layout)) {
          const [first] = await sql`select id from public.sections where board_id = ${b.id} order by position limit 1`;
          sectionId = first?.id ?? null;
        }
        const [row] = await sql`
          insert into public.posts (board_id, section_id, title, body, attachment, color, author_name,
                                    author_token_hash, approved, position, pinned, publish_at, lat, lng, place)
          values (${b.id}, ${sectionId}, ${String(p.title ?? '').slice(0, 200)}, ${String(p.body ?? '').slice(0, 5000)},
                  ${att ? sql.json(att) : null}, ${COLORS.includes(p.color) ? p.color : 'white'},
                  ${String(p.author_name ?? '선생님').slice(0, 40)}, ${MCP_AUTHOR_HASH}, true,
                  extract(epoch from clock_timestamp()) + ${i++ * 0.001},
                  ${p.pinned === true}, ${whenOf(p.publish_at)}, ${latOf(p.lat)}, ${lngOf(p.lng)}, ${String(p.place ?? '').slice(0, 200)})
          returning id, title`;
        created.push(row);
      }
      return { board: b.slug, created: created.length, posts: created, link: boardLink(siteUrl, b.slug) };
    }

    case 'update_post': {
      const [p] = await sql`select * from public.posts where id = ${String(args.post_id)}`;
      if (!p) throw new ToolError('글을 찾을 수 없어요.');
      const att = args.remove_attachment ? null : attachmentFrom(args) ?? p.attachment;
      const sectionId = args.section !== undefined ? await resolveSection(sql, p.board_id, args.section, true) : p.section_id;
      const [row] = await sql`
        update public.posts set
          title = ${args.title !== undefined ? String(args.title).slice(0, 200) : p.title},
          body = ${args.body !== undefined ? String(args.body).slice(0, 5000) : p.body},
          color = ${COLORS.includes(args.color) ? args.color : p.color},
          attachment = ${att ? sql.json(att) : null},
          section_id = ${sectionId},
          approved = ${typeof args.approved === 'boolean' ? args.approved : p.approved},
          pinned = ${typeof args.pinned === 'boolean' ? args.pinned : p.pinned},
          publish_at = ${args.publish_at !== undefined ? whenOf(args.publish_at) : p.publish_at},
          lat = ${args.lat !== undefined ? latOf(args.lat) : p.lat},
          lng = ${args.lng !== undefined ? lngOf(args.lng) : p.lng},
          place = ${args.place !== undefined ? String(args.place).slice(0, 200) : p.place}
        where id = ${p.id}
        returning id, title, approved, pinned, publish_at`;
      if (args.grade !== undefined) {
        const [b] = await sql`select settings from public.boards where id = ${p.board_id}`;
        if ((b.settings?.reactions ?? 'like') !== 'grade') throw new ToolError('이 보드는 점수(grade) 반응이 아니에요. update_board로 reactions를 grade로 바꿔 주세요.');
        const g = Math.round(Number(args.grade));
        if (!Number.isFinite(g) || g < 0 || g > 100) throw new ToolError('점수는 0부터 100까지예요.');
        if (g === 0) await sql`delete from public.reactions where post_id = ${p.id} and token_hash = 'grade'`;
        else await sql`insert into public.reactions (post_id, token_hash, value) values (${p.id}, 'grade', ${g})
                       on conflict (post_id, token_hash) do update set value = excluded.value`;
        await sql`select public.cb_refresh_reactions(${p.id})`;
        return { ...row, grade: g || null };
      }
      return row;
    }

    case 'approve_posts': {
      const b = await findBoard(sql, args.board);
      const ids: string[] = Array.isArray(args.post_ids) ? args.post_ids.map(String) : [];
      if (!args.all && !ids.length) throw new ToolError('post_ids를 주거나 all을 true로 해 주세요.');
      const rows = args.all
        ? await sql`update public.posts set approved = true where board_id = ${b.id} and not approved returning id`
        : await sql`update public.posts set approved = true where board_id = ${b.id} and id = any(${ids}::uuid[]) and not approved returning id`;
      return { approved: rows.length };
    }

    case 'delete_posts': {
      const ids: string[] = Array.isArray(args.post_ids) ? args.post_ids.map(String) : [];
      if (!ids.length) throw new ToolError('지울 post_ids를 주세요.');
      const rows = await sql`delete from public.posts where id = any(${ids}::uuid[]) returning id`;
      return { deleted: rows.length };
    }

    case 'remake_board': {
      const b = await findBoard(sql, args.board);
      const [{ r }] = await sql`select public.cb_remake_board(${b.id}, ${args.title ? String(args.title) : null}, ${args.with_posts === true}) as r`;
      return {
        slug: r.slug,
        title: r.board.title,
        link: boardLink(siteUrl, r.slug),
        admin_link: boardLink(siteUrl, r.slug, r.admin_key),
      };
    }

    case 'add_comment': {
      const [p] = await sql`select id, board_id from public.posts where id = ${String(args.post_id)}`;
      if (!p) throw new ToolError('글을 찾을 수 없어요.');
      if (!String(args.body ?? '').trim()) throw new ToolError('댓글 내용(body)을 주세요.');
      const [row] = await sql`
        insert into public.comments (post_id, board_id, author_name, author_token_hash, body)
        values (${p.id}, ${p.board_id}, ${String(args.author_name ?? '선생님').slice(0, 40)}, ${MCP_AUTHOR_HASH},
                ${String(args.body).slice(0, 1000)})
        returning id, body`;
      return row;
    }

    case 'export_board': {
      const b = await findBoard(sql, args.board);
      const posts = await sql`
        select p.id, s.title as section, s.position as spos, p.title, p.body, p.attachment, p.author_name,
               p.approved, p.reactions, p.created_at, p.position, p.poll_counts, p.place
          from public.posts p left join public.sections s on s.id = p.section_id
         where p.board_id = ${b.id} and (p.approved or ${Boolean(args.include_pending)})
         order by s.position nulls last, p.position, p.created_at`;
      const comments = await sql`
        select post_id, author_name, body from public.comments where board_id = ${b.id} order by created_at`;
      const byPost = new Map<string, Args[]>();
      for (const c of comments) byPost.set(c.post_id, [...(byPost.get(c.post_id) ?? []), c]);
      const lines = [`# ${b.icon} ${b.title}`, b.description ? `\n${b.description}` : '', `\n글 ${posts.length}개\n`];
      let lastSection: string | null = '\u0000';
      for (const p of posts) {
        if (p.section !== lastSection) {
          lines.push(`\n## ${p.section ?? '섹션 없음'}\n`);
          lastSection = p.section;
        }
        lines.push(`### ${p.title || '(제목 없음)'}${p.approved ? '' : ' [승인 대기]'}`);
        lines.push(`- 작성자: ${p.author_name || '이름 없음'} · ${new Date(p.created_at).toISOString().slice(0, 16).replace('T', ' ')} UTC`);
        if (p.reactions?.count) lines.push(`- 반응: ${JSON.stringify(p.reactions)}`);
        if (p.attachment?.type === 'poll') {
          const counts = p.poll_counts ?? {};
          lines.push(`- 투표: ${p.attachment.question || ''}`);
          p.attachment.options.forEach((o: string, i: number) => lines.push(`  - ${o}: ${counts[i] ?? 0}표`));
        } else if (p.attachment?.type === 'album') {
          lines.push(`- 사진 ${p.attachment.items.length}장: ${p.attachment.items.map((x: Args) => x.url).join(' ')}`);
        } else if (p.attachment?.url) lines.push(`- 첨부(${p.attachment.type}): ${p.attachment.url}`);
        if (p.place) lines.push(`- 장소: ${p.place}`);
        if (p.body) lines.push('', p.body);
        for (const c of byPost.get(p.id) ?? []) lines.push(`> 💬 ${c.author_name || '이름 없음'}: ${c.body}`);
        lines.push('');
      }
      return lines.join('\n');
    }
  }
  throw new ToolError(`'${name}' 도구는 없어요.`);
}
