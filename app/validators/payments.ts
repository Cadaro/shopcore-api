import vine from '@vinejs/vine';

export const createPaymentValidator = vine.create(
  vine.object({
    provider: vine.string().trim().minLength(1).maxLength(50),
    token: vine.enum(['success', 'decline'] as const),
  })
);
