import { gradeFor, DEFAULT_GRADE_BANDS, normalizeUgandaPhone, round1 } from './util';

describe('normalizeUgandaPhone', () => {
  it('accepts 07, 256 and +256 forms and returns +256', () => {
    expect(normalizeUgandaPhone('0772 123 456')).toBe('+256772123456');
    expect(normalizeUgandaPhone('256772123456')).toBe('+256772123456');
    expect(normalizeUgandaPhone('+256772123456')).toBe('+256772123456');
  });

  it('refuses numbers that are not Ugandan mobile format', () => {
    expect(() => normalizeUgandaPhone('12345')).toThrow();
  });

  it('returns null for an empty value', () => {
    expect(normalizeUgandaPhone('')).toBeNull();
  });
});

describe('grading', () => {
  it('maps percents to the default UCE bands', () => {
    expect(gradeFor(82, DEFAULT_GRADE_BANDS)).toBe('D1');
    expect(gradeFor(70, DEFAULT_GRADE_BANDS)).toBe('C3');
    expect(gradeFor(50, DEFAULT_GRADE_BANDS)).toBe('P7');
    expect(gradeFor(12, DEFAULT_GRADE_BANDS)).toBe('F9');
  });

  it('rounds to one decimal place', () => {
    expect(round1(66.66)).toBe(66.7);
  });
});
