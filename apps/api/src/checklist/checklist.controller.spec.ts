import { describe, expect, it } from 'vitest';
import { ROLES_KEY } from '../auth/decorators/roles.decorator';
import { ChecklistController } from './checklist.controller';
import { DrivingController } from '../driving/driving.controller';
import { RouteController } from '../route/route.controller';
import { SuggestionController } from '../suggestion/suggestion.controller';

describe('ChecklistController — quem exclui inspeção', () => {
  it('administrador e gestor excluem inspeções; o supervisor não', () => {
    const roles: string[] = Reflect.getMetadata(ROLES_KEY, ChecklistController.prototype.remove);
    expect(roles).toEqual(expect.arrayContaining(['ADMIN_EMPRESA', 'GESTOR', 'SUPER_ADMIN']));
    expect(roles).not.toContain('SUPERVISOR');
  });

  it('rotas, avaliações e sugestões: só administrador e gestor excluem', () => {
    for (const handler of [RouteController.prototype.removeTrip, DrivingController.prototype.remove, SuggestionController.prototype.remove]) {
      const roles: string[] = Reflect.getMetadata(ROLES_KEY, handler);
      expect(roles).toEqual(expect.arrayContaining(['ADMIN_EMPRESA', 'GESTOR']));
      expect(roles).not.toContain('SUPERVISOR');
      expect(roles).not.toContain('MOTORISTA');
    }
  });

  it('gestor e supervisor continuam consultando', () => {
    const roles: string[] = Reflect.getMetadata(ROLES_KEY, ChecklistController.prototype.findOne);
    expect(roles).toEqual(expect.arrayContaining(['GESTOR', 'SUPERVISOR']));
  });
});
