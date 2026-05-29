import { ReportCreateRequest } from "../../../../src/schemas/report-contract";

export async function POST(request: Request) {
  const payload = await request.json() as ReportCreateRequest;
  return Response.json({ reportId: payload.workspaceId });
}

export async function DELETE() {
  return Response.json({ deleted: true });
}
