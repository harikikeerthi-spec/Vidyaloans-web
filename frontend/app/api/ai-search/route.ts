import { NextRequest, NextResponse } from 'next/server';

export async function POST(request: NextRequest) {
  try {
    if (request.signal.aborted) {
      return NextResponse.json(
        { success: false, aborted: true, universities: [] },
        { status: 499 }
      );
    }

    const rawBody = await request.text();
    if (!rawBody || request.signal.aborted) {
      return NextResponse.json(
        { success: false, aborted: true, universities: [] },
        { status: 499 }
      );
    }

    const body = JSON.parse(rawBody);
    const baseApiUrl =
      process.env.BACKEND_URL ||
      process.env.NEXT_PUBLIC_API_URL ||
      'http://127.0.0.1:5000';
    const apiUrl = baseApiUrl.endsWith('/api')
      ? baseApiUrl.slice(0, -4)
      : baseApiUrl;

    const response = await fetch(`${apiUrl}/api/ai-search`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: request.signal,
    });

    if (!response.ok) {
      return NextResponse.json(
        { success: false, message: 'Server AI search failed', universities: [] },
        { status: response.status }
      );
    }

    const data = await response.json();
    return NextResponse.json(data);
  } catch (err: any) {
    if (
      request.signal.aborted ||
      err?.name === 'AbortError' ||
      err?.code === 'ECONNRESET' ||
      err instanceof SyntaxError
    ) {
      return NextResponse.json(
        { success: false, aborted: true, universities: [] },
        { status: 499 }
      );
    }
    console.error('API Search Proxy Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || String(err), universities: [] },
      { status: 500 }
    );
  }
}
