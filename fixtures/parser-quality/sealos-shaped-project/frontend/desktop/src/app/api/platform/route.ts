export async function GET() {
  return Response.json({ platform: "fixture" });
}

export async function POST(request) {
  return Response.json(await request.json());
}
