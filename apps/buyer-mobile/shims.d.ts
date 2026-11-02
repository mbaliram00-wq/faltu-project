// Expo's Node-style env substitutions are typed here because this app's tsconfig
// intentionally limits ambient types to React. React Native and Expo module
// types come from the installed SDK packages.
declare const process: { env?: Record<string, string | undefined> };

declare module 'react-native-razorpay' {
  export interface RazorpayOptions {
    key: string;
    amount: number;
    currency: string;
    name?: string;
    description?: string;
    order_id: string;
    prefill?: { email?: string; contact?: string; name?: string };
    theme?: { color?: string };
  }
  export interface RazorpaySuccess {
    razorpay_payment_id: string;
    razorpay_order_id: string;
    razorpay_signature: string;
  }
  const RazorpayCheckout: {
    open: (options: RazorpayOptions) => Promise<RazorpaySuccess>;
  };
  export default RazorpayCheckout;
}
