export interface SurgeZone {
  id: string;
  h3Index: string;
  intensity: number;
  riderShortage: number;
}

export interface DispatchOffer {
  id: string;
  orderId: string;
  riderId: string;
  status: 'CREATED' | 'OFFERED' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED' | 'WITHDRAWN';
}
