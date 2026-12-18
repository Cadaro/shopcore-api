import AdminUserService from '#services/admin_user_service';
import { updateUserRoleValidator } from '#validators/user';
import { inject } from '@adonisjs/core';
import type { HttpContext } from '@adonisjs/core/http';

@inject()
export default class AdminUsersController {
  constructor(private adminUserService: AdminUserService) {}

  async updateRole({ params, request, response }: HttpContext) {
    const { role } = await request.validateUsing(updateUserRoleValidator);
    await this.adminUserService.updateUserRole(params.userId, role);
    return response.noContent();
  }
}
