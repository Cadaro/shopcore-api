import { NotFoundException } from '#exceptions/domain_exception';
import User from '#models/user';
import { Role } from '#types/enum/role';

export default class AdminUserService {
  async updateUserRole(userId: string, role: Role): Promise<void> {
    const user = await User.findBy({ uuid: userId });
    if (!user) {
      throw new NotFoundException(`User ${userId} not found`);
    }

    user.role = role;
    await user.save();
  }
}
