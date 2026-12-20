import { fromMinor, toMinor } from '#common/money';

export const moneyColumn = {
  prepare: (value: number | null) => (value === null ? null : toMinor(value).toString()),
  consume: (value: string | number | null) => (value === null ? null : fromMinor(value)),
};
