export type Artwork = {
  id: number;
  title: string;
  creation_date?: string | null;
  technique?: string | null;
  department?: string | null;
  url?: string | null;
  creators?: { description?: string | null }[] | null;
  images?: {
    web?: {
      url?: string | null;
    } | null;
  } | null;
};

type ArtworkDimensionSet = Partial<
  Record<
    'height' | 'width' | 'depth' | 'height_inch' | 'width_inch' | 'depth_inch',
    number
  >
>;

export type ArtworkDetail = Artwork & {
  accession_number?: string | null;
  description?: string | null;
  did_you_know?: string | null;
  dimensions?: Record<string, ArtworkDimensionSet | null> | string | null;
  creditline?: string | null;
};

type ArtworkListResponse = {
  data?: Artwork[];
};

type ArtworkDetailResponse = {
  data?: ArtworkDetail;
};

const API_URL = 'https://openaccess-api.clevelandart.org/api/artworks/';
export const ARTWORK_PAGE_SIZE = 12;
const DETAIL_FIELDS =
  'id,title,accession_number,creation_date,creators,technique,department,images,url,description,did_you_know,dimensions,creditline';

export async function fetchArtworks(
  query: string,
  options: { skip?: number; signal?: AbortSignal } = {},
): Promise<Artwork[]> {
  const params = new URLSearchParams({
    limit: String(ARTWORK_PAGE_SIZE),
    has_image: '1',
    fields: 'id,title,creation_date,creators,technique,department,images,url',
    skip: String(options.skip ?? 0),
  });
  const normalizedQuery = query.trim();
  if (normalizedQuery) {
    params.set('q', normalizedQuery);
  }

  const response = await fetch(`${API_URL}?${params.toString()}`, { signal: options.signal });
  if (!response.ok) {
    throw new Error(`The museum service returned an error (${response.status}).`);
  }

  const result = (await response.json()) as ArtworkListResponse;
  if (!Array.isArray(result.data)) {
    throw new Error('The museum service returned an unexpected response.');
  }

  return result.data;
}

export async function fetchArtworkDetail(
  id: number,
  signal?: AbortSignal,
): Promise<ArtworkDetail> {
  const params = new URLSearchParams({ fields: DETAIL_FIELDS });
  const response = await fetch(`${API_URL}${id}?${params.toString()}`, { signal });
  if (!response.ok) {
    throw new Error(`The museum service returned an error (${response.status}).`);
  }

  const result = (await response.json()) as ArtworkDetailResponse;
  if (!result.data || typeof result.data !== 'object' || Array.isArray(result.data)) {
    throw new Error('The museum service returned unexpected artwork details.');
  }

  return result.data;
}
