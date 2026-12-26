import type { MetadataRoute } from 'next'

import { SITE_URL } from '@/lib/site'

// Follows the one site address (D-032). The per-state search files and the functions are for the pages, not for search results.
export const dynamic = 'force-static'

export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: '*', allow: '/', disallow: ['/data/', '/api/'] }], sitemap: [`${SITE_URL}/sitemap.xml`, `${SITE_URL}/updates/sitemap.xml`] }
}
