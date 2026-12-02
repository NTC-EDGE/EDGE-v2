// @ts-expect-error - bun test runtime module
import { describe, it, expect } from 'bun:test';
import { createEmployeeFormSchema, EmployeeFormData } from './employeeSchema';

function buildBaseEmployee(overrides: Partial<EmployeeFormData> = {}): EmployeeFormData {
  return {
    role: 'Evaluator',
    lastName: 'Dela Cruz',
    firstName: 'Juan',
    middleName: '',
    suffix: '',
    email: 'juan.delacruz@ntc.gov.ph',
    fieldOffice: 'Main Office',
    region: 'Region X',
    level: '',
    title: '',
    division: '',
    position: '',
    designation: '',
    signatureDisplay: 'beside',
    signatureFileName: null,
    provisioningMethod: 'email',
    password: '',
    confirmPassword: '',
    ...overrides,
  };
}

describe('createEmployeeFormSchema password validation', () => {
  const createSchema = createEmployeeFormSchema(false);
  const editSchema = createEmployeeFormSchema(true);

  it('allows blank password when Send Email Invitation is selected', () => {
    const result = createSchema.safeParse(
      buildBaseEmployee({ provisioningMethod: 'email', password: '', confirmPassword: '' })
    );
    expect(result.success).toBe(true);
  });

  it('rejects empty password when Manual Account Setup is selected', () => {
    const result = createSchema.safeParse(
      buildBaseEmployee({ provisioningMethod: 'manual', password: '', confirmPassword: '' })
    );
    expect(result.success).toBe(false);
  });

  it('rejects password shorter than 8 characters when Manual Account Setup is selected', () => {
    const result = createSchema.safeParse(
      buildBaseEmployee({ provisioningMethod: 'manual', password: 'short', confirmPassword: 'short' })
    );
    expect(result.success).toBe(false);
  });

  it('rejects mismatched confirmPassword when Manual Account Setup is selected', () => {
    const result = createSchema.safeParse(
      buildBaseEmployee({
        provisioningMethod: 'manual',
        password: 'StrongPassword@123',
        confirmPassword: 'DifferentPassword@123',
      })
    );
    expect(result.success).toBe(false);
  });

  it('accepts valid matching password and confirmPassword when Manual Account Setup is selected', () => {
    const result = createSchema.safeParse(
      buildBaseEmployee({
        provisioningMethod: 'manual',
        password: 'StrongPassword@123',
        confirmPassword: 'StrongPassword@123',
      })
    );
    expect(result.success).toBe(true);
  });

  it('does not require password when editing an existing employee', () => {
    const result = editSchema.safeParse(
      buildBaseEmployee({ provisioningMethod: 'manual', password: '', confirmPassword: '' })
    );
    expect(result.success).toBe(true);
  });
});
