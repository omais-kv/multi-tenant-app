jest.mock('../../common/decorators/tenant-access.decorator', () => ({
  TenantAccess: () => () => undefined,
}));

jest.mock('./swagger', () => ({
  TenantJobPositionsSwagger: {
    Tags: () => () => undefined,
    Auth: () => () => undefined,
    Create: () => () => undefined,
    FindAll: () => () => undefined,
    Search: () => () => undefined,
    FindOne: () => () => undefined,
    Update: () => () => undefined,
    Delete: () => () => undefined,
  },
}));

jest.mock('../../common/swagger', () => ({
  BulkDeleteSwagger: () => () => undefined,
}));

import { JobPositionController } from './job-positions.controller';
import { JobPositionsService } from './job-positions.service';

describe('JobPositionController search query aliases', () => {
  let controller: JobPositionController;
  let service: { search: jest.Mock };

  const req = { tenantConnection: { options: { database: 'tenant_aa' } } };

  beforeEach(() => {
    service = {
      search: jest.fn().mockResolvedValue({ success: true, count: 0, data: [] }),
    };
    controller = new JobPositionController(service as unknown as JobPositionsService);
  });

  it('forwards departmentId (camelCase) to the service search filter', async () => {
    await controller.search(req, undefined, undefined, undefined, undefined, undefined, '1', '500');

    expect(service.search).toHaveBeenCalledWith(req, 500, {
      name: undefined,
      description: undefined,
      permissionId: undefined,
      departmentId: 1,
    });
  });

  it('forwards department_id (snake_case) to the service search filter', async () => {
    await controller.search(req, undefined, undefined, undefined, undefined, '1', undefined, '15');

    expect(service.search).toHaveBeenCalledWith(req, 15, {
      name: undefined,
      description: undefined,
      permissionId: undefined,
      departmentId: 1,
    });
  });

  it('prefers departmentId over department_id when both are sent', async () => {
    await controller.search(req, undefined, undefined, undefined, undefined, '9', '1', '15');

    expect(service.search).toHaveBeenCalledWith(
      req,
      15,
      expect.objectContaining({ departmentId: 1 }),
    );
  });

  it('forwards permissionId and permission_id the same way', async () => {
    await controller.search(req, undefined, undefined, undefined, '5', undefined, undefined, '15');
    expect(service.search).toHaveBeenCalledWith(
      req,
      15,
      expect.objectContaining({ permissionId: 5 }),
    );

    service.search.mockClear();
    await controller.search(req, undefined, undefined, '7', undefined, undefined, undefined, '15');
    expect(service.search).toHaveBeenCalledWith(
      req,
      15,
      expect.objectContaining({ permissionId: 7 }),
    );
  });

  it('returns empty when only limit is sent (no recognized filters)', async () => {
    // Mirrors the frontend bug: camelCase departmentId was previously ignored,
    // so search saw no filters and returned count: 0.
    await controller.search(req, undefined, undefined, undefined, undefined, undefined, undefined, '500');

    expect(service.search).toHaveBeenCalledWith(req, 500, {
      name: undefined,
      description: undefined,
      permissionId: undefined,
      departmentId: undefined,
    });
  });
});
