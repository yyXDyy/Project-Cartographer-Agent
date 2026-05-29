import { OrderCreateRequest } from "../../../src/schemas/order-contract";

export async function POST(request: Request): Promise<Response> {
  const payload: OrderCreateRequest = await request.json();
  return Response.json({ id: payload.productId });
}

export async function GET(): Promise<Response> {
  return Response.json([]);
}
