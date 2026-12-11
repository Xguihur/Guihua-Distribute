export const DEMO_ACTIVITY_ID = '11111111-1111-4111-8111-111111111111';
export const DEMO_ACTIVITY_TITLE = '深秋山径·城市边缘徒步';
export const DEMO_ACTIVITY_CAPACITY = 50;

export interface DemoUser {
  id: string;
  name: string;
}

export const DEMO_USERS: readonly DemoUser[] = [
  { id: '22222222-2222-4222-8222-000000000001', name: '林见山' },
  { id: '22222222-2222-4222-8222-000000000002', name: '沈望舒' },
  { id: '22222222-2222-4222-8222-000000000003', name: '顾长风' },
  { id: '22222222-2222-4222-8222-000000000004', name: '苏晚晴' },
  { id: '22222222-2222-4222-8222-000000000005', name: '程遇' },
] as const;

export function isDemoUserId(value: string): boolean {
  return DEMO_USERS.some((user) => user.id === value);
}
