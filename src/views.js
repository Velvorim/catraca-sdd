export const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const brl = (cents) =>
  'R$ ' + (cents / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const fmtDate = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });
export const dateBR = (d) => fmtDate.format(new Date(d));

export function page(req, title, body) {
  const u = req.user;
  const nav = [`<a href="/">Vitrine</a>`];
  if (u?.role === 'participant') nav.push(`<a href="/my-tickets">Meus ingressos</a>`);
  if (u?.role === 'organizer') nav.push(`<a href="/org">Área do organizador</a>`);
  nav.push(
    u
      ? `<span>${esc(u.name)}</span> <form method="post" action="/logout" style="display:inline"><button>Sair</button></form>`
      : `<a href="/login">Entrar</a> <a href="/signup">Criar conta</a>`
  );
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(title)} · Catraca</title>
<style>body{font-family:system-ui,sans-serif;max-width:860px;margin:2rem auto;padding:0 1rem}nav{display:flex;gap:1rem;align-items:center;border-bottom:1px solid #ccc;padding-bottom:.5rem}.error{color:#b00020}.event{border:1px solid #ddd;padding:1rem;margin:1rem 0}table{border-collapse:collapse}td,th{border:1px solid #ddd;padding:.3rem .6rem}</style>
</head><body><nav><strong>Catraca</strong>${nav.join(' ')}</nav>
<main><h1>${esc(title)}</h1>
${body}
</main></body></html>`;
}

export const send = (res, status, html) => res.status(status).type('html').send(html);
