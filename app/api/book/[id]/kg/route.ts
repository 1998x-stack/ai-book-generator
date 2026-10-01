import { loadKG } from '@/lib/book/kg-engine';
import { CONFIG } from '@/lib/config';

export async function GET(
  _request: Request,
  { params }: { params: { id: string } }
) {
  const bookId = params.id;
  if (!CONFIG.validation.uuidPattern.test(bookId)) {
    return Response.json({ error: 'Invalid book ID' }, { status: 400 });
  }

  try {
    const kg = loadKG(bookId);
    return Response.json(kg);
  } catch {
    return Response.json({ error: 'KG not found' }, { status: 404 });
  }
}
