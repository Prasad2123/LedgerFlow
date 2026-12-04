import { useEffect } from 'react';

interface SeoOptions {
  title?: string;
  description?: string;
  canonicalPath?: string;
  noindex?: boolean;
}

function upsertMeta(attr: 'name' | 'property', key: string, content: string) {
  let el = document.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertLink(rel: string, href: string) {
  let el = document.querySelector(`link[rel="${rel}"]`) as HTMLLinkElement | null;
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', rel);
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

export function usePageSeo({ title, description, canonicalPath, noindex = false }: SeoOptions) {
  useEffect(() => {
    const resolvedTitle = title || 'LedgerFlow';
    document.title = resolvedTitle;

    const resolvedDescription =
      description ||
      'LedgerFlow brings inventory tracking, GST billing, purchases, warehouses, and employee permissions into one workspace.';

    upsertMeta('name', 'description', resolvedDescription);
    upsertMeta('property', 'og:title', resolvedTitle);
    upsertMeta('property', 'og:description', resolvedDescription);
    upsertMeta('property', 'og:type', 'website');
    upsertMeta('name', 'robots', noindex ? 'noindex, nofollow' : 'index, follow');

    if (canonicalPath && typeof window !== 'undefined') {
      upsertLink('canonical', `${window.location.origin}${canonicalPath}`);
    }
  }, [title, description, canonicalPath, noindex]);
}
