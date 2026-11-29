import { test } from '@japa/runner';
import { randomUUID } from 'node:crypto';
import db from '@adonisjs/lucid/services/db';
import Category from '#models/category';
import AdminStockService from '#services/admin_stock_service';
import AdminCategoryService from '#services/admin_category_service';
import TokenService from '#services/token_service';
import { newItemWithoutItemId } from '#tests/data/items/new_item_without_item_id';
import { CreateUser } from '#tests/data/users/user';
import { generateRoleAdmin } from '#tests/data/users/role_admin';
import { generateRoleStaff } from '#tests/data/users/role_staff';
import { generateRoleUser } from '#tests/data/users/role_user';

test.group('Admin categories', () => {
  async function token(role = generateRoleAdmin()) {
    const user = await new CreateUser(role).create();
    return (await new TokenService().createToken(user)).token;
  }

  test('returns DTOs rather than category models from service operations', async ({ assert }) => {
    const service = new AdminCategoryService();
    const created = await service.create({ name: 'DTO category' });
    const listed = (await service.list()).find((category) => category.id === created.id);
    assert.exists(listed);
    const detail = await service.show(created.id);
    const updated = await service.update(created.id, { name: 'Updated DTO category' });
    const deleted = await service.delete(created.id);

    for (const result of [created, listed, detail, updated, deleted]) {
      assert.notInstanceOf(result, Category);
      assert.notProperty(result, 'isDefault');
    }
    assert.deepEqual(created, { id: created.id, name: 'DTO category', parentId: null });
    assert.deepEqual(listed, created);
    assert.deepEqual(updated, { id: created.id, name: 'Updated DTO category', parentId: null });
    assert.deepEqual(deleted, { id: created.id });
    assert.equal(detail.id, created.id);
    assert.exists(detail.createdAt);
    assert.exists(detail.updatedAt);
  });

  test('manages the hierarchy and rejects cycles and non-leaf deletion', async ({
    assert,
    client,
  }) => {
    const admin = await token();
    const root = await client
      .post('/api/admin/categories')
      .bearerToken(admin)
      .json({ name: 'Root' });
    root.assertStatus(201);
    const rootId = root.body().id;
    const child = await client.post('/api/admin/categories').bearerToken(admin).json({
      name: 'Child',
      parentId: rootId,
    });
    child.assertStatus(201);
    const childId = child.body().id;
    const list = await client.get('/api/admin/categories').bearerToken(admin);
    list.assertStatus(200);
    assert.includeDeepMembers(list.body(), [
      { id: rootId, name: 'Root', parentId: null },
      { id: childId, name: 'Child', parentId: rootId },
    ]);
    await db.from('categories').where('id', childId).update({ updated_at: '2020-01-02 03:04:05' });
    const detail = await client.get(`/api/admin/categories/${childId}`).bearerToken(admin);
    detail.assertStatus(200);
    detail.assertBodyContains({ id: childId, parentId: rootId });
    assert.onlyProperties(detail.body(), ['id', 'name', 'parentId', 'createdAt', 'updatedAt']);
    assert.isString(detail.body().createdAt);
    assert.isString(detail.body().updatedAt);
    assert.isFalse(Number.isNaN(Date.parse(detail.body().createdAt)));
    assert.equal(Date.parse(detail.body().updatedAt), Date.parse('2020-01-02T03:04:05Z'));
    (
      await client
        .patch(`/api/admin/categories/${rootId}`)
        .bearerToken(admin)
        .json({ parentId: childId })
    ).assertStatus(409);
    (
      await client
        .patch(`/api/admin/categories/${rootId}`)
        .bearerToken(admin)
        .json({ parentId: rootId })
    ).assertStatus(409);
    (
      await client
        .post('/api/admin/categories')
        .bearerToken(admin)
        .json({ name: 'Orphan', parentId: 999999 })
    ).assertStatus(404);
    (await client.delete(`/api/admin/categories/${rootId}`).bearerToken(admin)).assertStatus(409);
    (
      await client
        .patch(`/api/admin/categories/${childId}`)
        .bearerToken(admin)
        .json({ parentId: null })
    ).assertStatus(200);
    (await client.delete(`/api/admin/categories/${rootId}`).bearerToken(admin)).assertStatus(200);
    (await client.get(`/api/admin/categories/${childId}`).bearerToken(admin)).assertStatus(200);
    const defaultCategory = list
      .body()
      .find((category: { name: string }) => category.name === 'uncategorized');
    (
      await client.delete(`/api/admin/categories/${defaultCategory.id}`).bearerToken(admin)
    ).assertStatus(409);
    (
      await client
        .patch(`/api/admin/categories/${defaultCategory.id}`)
        .bearerToken(admin)
        .json({ parentId: childId })
    ).assertStatus(409);
    (
      await client
        .patch(`/api/admin/categories/${defaultCategory.id}`)
        .bearerToken(admin)
        .json({ name: 'Renamed' })
    ).assertStatus(409);
  });

  test('enforces access for all category operations', async ({ client }) => {
    const customer = await token(generateRoleUser());
    const staff = await token(generateRoleStaff());
    for (const method of ['get', 'post'] as const) {
      (await client[method]('/api/admin/categories').json({ name: 'Test' })).assertStatus(401);
      (
        await client[method]('/api/admin/categories').bearerToken(customer).json({ name: 'Test' })
      ).assertStatus(403);
    }
    for (const method of ['get', 'patch', 'delete'] as const) {
      (await client[method]('/api/admin/categories/1').json({ name: 'Test' })).assertStatus(401);
      (
        await client[method]('/api/admin/categories/1').bearerToken(customer).json({ name: 'Test' })
      ).assertStatus(403);
    }
    (await client.get('/api/admin/categories').bearerToken(staff)).assertStatus(200);
    (
      await client.post('/api/admin/categories').bearerToken(staff).json({ name: 'Staff' })
    ).assertStatus(201);
  });

  test('updates category sets, preserves no-op versions, and reassigns only when necessary', async ({
    assert,
    client,
  }) => {
    const admin = await token();
    const stock = await new AdminStockService().createSingleItemStock({
      ...newItemWithoutItemId,
      itemId: randomUUID(),
    });
    const stockDto = await new AdminStockService().fetchSingleStockItem(stock.itemId);
    assert.notInstanceOf(stockDto.categories[0], Category);
    assert.notProperty(stockDto.categories[0], 'isDefault');
    const url = `/api/admin/stocks/${stock.itemId}`;
    const before = (await client.get(url).bearerToken(admin)).body();
    assert.lengthOf(before.categories, 1);
    const defaultId = before.categories[0].id;
    assert.equal(before.categories[0].name, 'uncategorized');
    const first = (
      await client.post('/api/admin/categories').bearerToken(admin).json({ name: 'First' })
    ).body();
    const second = (
      await client.post('/api/admin/categories').bearerToken(admin).json({ name: 'Second' })
    ).body();
    const patch = (version: number, data: object) =>
      client.patch(url).bearerToken(admin).header('If-Match', `"${version}"`).json(data);

    const assigned = await patch(before.version, { categoryIds: [defaultId, first.id, second.id] });
    assigned.assertStatus(200);
    assert.equal(assigned.body().version, before.version + 1);
    assert.sameMembers(
      assigned.body().categories.map((category: { id: number }) => category.id),
      [defaultId, first.id, second.id]
    );
    const noOp = await patch(assigned.body().version, {
      categoryIds: [second.id, first.id, defaultId],
    });
    noOp.assertStatus(200);
    assert.equal(noOp.body().version, assigned.body().version);
    (await patch(before.version, { categoryIds: [] })).assertStatus(412);
    (await patch(noOp.body().version, { categoryIds: [first.id, first.id] })).assertStatus(422);
    (await patch(noOp.body().version, { categoryIds: [999999] })).assertStatus(422);
    (await patch(noOp.body().version, { categoryIds: null })).assertStatus(422);

    const withoutDefault = await patch(noOp.body().version, { categoryIds: [first.id, second.id] });
    withoutDefault.assertStatus(200);
    const deletedFirst = await client
      .delete(`/api/admin/categories/${first.id}`)
      .bearerToken(admin);
    deletedFirst.assertStatus(200);
    const afterFirst = (await client.get(url).bearerToken(admin)).body();
    assert.equal(afterFirst.version, withoutDefault.body().version + 1);
    assert.deepEqual(
      afterFirst.categories.map((category: { id: number }) => category.id),
      [second.id]
    );
    (await patch(withoutDefault.body().version, { name: 'Stale name' })).assertStatus(412);
    (await client.delete(`/api/admin/categories/${second.id}`).bearerToken(admin)).assertStatus(
      200
    );
    const afterSecond = (await client.get(url).bearerToken(admin)).body();
    assert.equal(afterSecond.version, afterFirst.version + 1);
    assert.deepEqual(
      afterSecond.categories.map((category: { id: number }) => category.id),
      [defaultId]
    );
    const empty = await patch(afterSecond.version, { categoryIds: [] });
    empty.assertStatus(200);
    assert.equal(empty.body().version, afterSecond.version);
    const omitted = await patch(afterSecond.version, { name: 'Updated name' });
    omitted.assertStatus(200);
    assert.deepEqual(omitted.body().categories, afterSecond.categories);
  });

  test('serializes competing hierarchy changes and category assignment with deletion', async ({
    assert,
    client,
  }) => {
    const admin = await token();
    const a = (
      await client.post('/api/admin/categories').bearerToken(admin).json({ name: 'A' })
    ).body();
    const b = (
      await client.post('/api/admin/categories').bearerToken(admin).json({ name: 'B' })
    ).body();
    const [moveA, moveB] = await Promise.all([
      client
        .patch(`/api/admin/categories/${a.id}`)
        .bearerToken(admin)
        .json({ parentId: b.id })
        .then((response) => response),
      client
        .patch(`/api/admin/categories/${b.id}`)
        .bearerToken(admin)
        .json({ parentId: a.id })
        .then((response) => response),
    ]);
    assert.sameMembers([moveA.status(), moveB.status()], [200, 409]);

    const category = (
      await client.post('/api/admin/categories').bearerToken(admin).json({ name: 'Temporary' })
    ).body();
    const stock = await new AdminStockService().createSingleItemStock({
      ...newItemWithoutItemId,
      itemId: randomUUID(),
    });
    const url = `/api/admin/stocks/${stock.itemId}`;
    const before = (await client.get(url).bearerToken(admin)).body();
    const [patch, deletion] = await Promise.all([
      client
        .patch(url)
        .bearerToken(admin)
        .header('If-Match', `"${before.version}"`)
        .json({ categoryIds: [category.id] })
        .then((response) => response),
      client
        .delete(`/api/admin/categories/${category.id}`)
        .bearerToken(admin)
        .then((response) => response),
    ]);
    deletion.assertStatus(200);
    assert.include([200, 422], patch.status());
    const after = (await client.get(url).bearerToken(admin)).body();
    assert.deepEqual(after.categories, before.categories);
    assert.equal(after.version, before.version + (patch.status() === 200 ? 2 : 0));
  });

  test('rolls back category deletion if an affected stock version cannot be incremented', async ({
    assert,
  }) => {
    const categories = new AdminCategoryService();
    const category = await categories.create({ name: 'Rollback' });
    const stockService = new AdminStockService();
    const stocks = await Promise.all(
      [0, 1].map(() =>
        stockService.createSingleItemStock({ ...newItemWithoutItemId, itemId: randomUUID() })
      )
    );
    for (const stock of stocks) {
      await stockService.updateSingleItemStock(stock.itemId, { categoryIds: [category.id] }, 1);
    }
    await db.from('stocks').where('item_id', stocks[1].itemId).update({ version: 2147483647 });
    await assert.rejects(() => categories.delete(category.id));
    assert.equal((await categories.show(category.id)).name, 'Rollback');
    const first = await stockService.fetchSingleStockItem(stocks[0].itemId);
    const second = await stockService.fetchSingleStockItem(stocks[1].itemId);
    assert.equal(first.version, 2);
    assert.equal(second.version, 2147483647);
    assert.deepEqual(
      first.categories.map(({ id }) => id),
      [category.id]
    );
    assert.deepEqual(
      second.categories.map(({ id }) => id),
      [category.id]
    );
  });
});
