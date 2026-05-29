export type OrderCreateRequest = {
  productId: string;
  quantity: number;
};

export type OrderCreateResponse = {
  orderId: string;
};
