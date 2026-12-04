import type { MouseEvent } from 'react';
import { ArrowLeft, ArrowUpRight } from '@phosphor-icons/react';
import { blogPosts, type BlogPost } from './content/blog';
import { SiteLink, navigate } from './navigation';

/** Articles keep the URL they had in the WordPress site: /<slug>. */
export const blogPath = (post: BlogPost) => `/${post.slug}`;
export const findPost = (path: string) => blogPosts.find(post => blogPath(post) === path);

const dateFormat = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
export const formatDate = (date: string) => dateFormat.format(new Date(`${date}T12:00:00Z`));

function Meta({ post }: { post: BlogPost }) {
  return <p className="blog-meta"><time dateTime={post.date}>{formatDate(post.date)}</time><span>{post.minutes} min de lectura</span></p>;
}

function PostCard({ post, featured = false }: { post: BlogPost; featured?: boolean }) {
  const Heading = featured ? 'h2' : 'h3';
  return <article className={`blog-card${featured ? ' blog-card-featured' : ''}`}>
    <SiteLink href={blogPath(post)} className="blog-card-link">
      {post.image && <span className="blog-card-media"><img src={post.image} width={post.imageWidth} height={post.imageHeight} alt="" loading={featured ? undefined : 'lazy'} /></span>}
      <span className="blog-card-copy">
        <Meta post={post} />
        <Heading>{post.title}</Heading>
        <span className="blog-card-text">{post.description}</span>
        <span className="blog-card-more">Leer artículo<ArrowUpRight size={18} aria-hidden="true" /></span>
      </span>
    </SiteLink>
  </article>;
}

export function BlogIndex() {
  const [latest, ...rest] = blogPosts;
  return <>
    <section className="blog-head section-wrap">
      <p className="eyebrow">Blog de Vasees</p>
      <h1 tabIndex={-1}>Ideas sobre marca, propósito y <em>una vida más larga.</em></h1>
      <p>Lo que aprendemos acompañando marcas y equipos: comunicación honesta, cultura, propósito y longevidad.</p>
    </section>
    <section className="blog-list section-wrap" aria-label="Artículos">
      <PostCard post={latest} featured />
      <div className="blog-grid">{rest.map(post => <PostCard key={post.slug} post={post} />)}</div>
    </section>
  </>;
}

/** Internal links inside migrated articles navigate within the app instead of reloading the page. */
function followInternal(event: MouseEvent<HTMLDivElement>) {
  const link = (event.target as HTMLElement).closest('a');
  const href = link?.getAttribute('href');
  if (!link || !href || !href.startsWith('/') || link.target || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  navigate(href);
}

export function BlogArticle({ post }: { post: BlogPost }) {
  const index = blogPosts.indexOf(post);
  const related = [...blogPosts.slice(index + 1), ...blogPosts.slice(0, index)].slice(0, 3);
  return <article className="blog-article">
    <header className="blog-article-head section-wrap">
      <SiteLink className="blog-back" href="/blog"><ArrowLeft size={18} aria-hidden="true" />Blog</SiteLink>
      <h1 tabIndex={-1}>{post.title}</h1>
      <Meta post={post} />
    </header>
    {post.image && <figure className="blog-article-figure"><img src={post.image} width={post.imageWidth} height={post.imageHeight} alt={post.imageAlt} fetchPriority="high" /></figure>}
    {/* Sanitized at import time: only paragraphs, headings, lists, quotes, emphasis and links remain. */}
    <div className="blog-prose" onClick={followInternal} dangerouslySetInnerHTML={{ __html: post.html }} />
    <aside className="blog-cta">
      <p className="eyebrow">Vasees</p>
      <h2>¿Quieres conversar sobre el propósito de tu marca o tu equipo?</h2>
      <SiteLink className="button button-dark" href="/?interes=explorar#contacto">Hablemos<ArrowUpRight size={20} aria-hidden="true" /></SiteLink>
    </aside>
    <section className="blog-related section-wrap" aria-labelledby="related-heading">
      <h2 id="related-heading">Sigue leyendo</h2>
      <div className="blog-grid">{related.map(item => <PostCard key={item.slug} post={item} />)}</div>
    </section>
  </article>;
}
