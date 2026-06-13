import { type NextRequest, NextResponse } from 'next/server';

// POST /api/audit
// Forwards the audit request to the MantleShield agent service.
// The agent service handles: Slither, LLM synthesis, PoC generation,
// gas profiling, IPFS pinning, and on-chain attestation.
// AGENT_SERVICE_URL is set in .env.local.

export async function POST(req: NextRequest) {
  const agentUrl = process.env.AGENT_SERVICE_URL;
  if (!agentUrl) {
    return NextResponse.json(
      { error: 'AGENT_SERVICE_URL is not configured. Set it in .env.local.' },
      { status: 503 },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json() as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const { source, address } = body;
  if (!source && !address) {
    return NextResponse.json(
      { error: 'Provide either "source" (Solidity source code) or "address" (deployed contract address)' },
      { status: 400 },
    );
  }

  try {
    const upstream = await fetch(`${agentUrl}/audit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source, address }),
      // No timeout setting here — agent may take 30-120s for full pipeline
    });

    if (!upstream.ok) {
      const errBody = await upstream.json().catch(() => ({})) as Record<string, unknown>;
      return NextResponse.json(
        { error: (errBody.error as string | undefined) ?? `Agent service returned ${upstream.status}` },
        { status: upstream.status },
      );
    }

    const data = await upstream.json() as Record<string, unknown>;
    return NextResponse.json(data);
  } catch (err) {
    console.error('[/api/audit] agent service call failed:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to reach agent service' },
      { status: 502 },
    );
  }
}
