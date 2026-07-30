export type DispatchAssignment = {
  id: string;
  orderId: string;
  riderId: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
};

export type QueueOrder = {
  id: string;
  storeId: string;
  status: string;
  totalPaisa: number;
  buyerId: string;
  assignment: DispatchAssignment | null;
};
