import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function channel(value: number): number {
  const scaled = value / 255;
  return scaled <= 0.04045 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const value = hex.replace('#', '');
  const red = channel(Number.parseInt(value.slice(0, 2), 16));
  const green = channel(Number.parseInt(value.slice(2, 4), 16));
  const blue = channel(Number.parseInt(value.slice(4, 6), 16));
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(foreground: string, background: string): number {
  const lighter = Math.max(luminance(foreground), luminance(background));
  const darker = Math.min(luminance(foreground), luminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

test('report header summary and score text meet WCAG AA on their backgrounds', () => {
  const report = readFileSync(new URL('../src/components/report/ReportPage.tsx', import.meta.url), 'utf8');
  assert.match(report, /text-base leading-7 text-charcoal/);
  assert.match(report, /text-lg leading-8 text-charcoal/);
  assert.match(report, /text-surface">\{label\}/);
  assert.match(report, /font-semibold text-surface">\{score\}\/100/);

  assert.ok(contrast('#f5f2ef', '#151515') >= 4.5, 'header summary on the dark header');
  assert.ok(contrast('#151515', '#f5f2ef') >= 4.5, 'score text on the light report card');
  assert.ok(contrast('#6b6868', '#151515') < 4.5, 'previous header summary colour failed AA');
  assert.ok(contrast('#f5f2ef', '#f5f2ef') < 3, 'previous score number colour failed on the light card');
});

test('report card headings use a dark token that meets WCAG AA on the light card', () => {
  const report = readFileSync(new URL('../src/components/report/ReportPage.tsx', import.meta.url), 'utf8');
  assert.match(report, /const REPORT_HEADING_CLASS = 'font-display font-semibold text-surface'/);
  assert.match(report, /Creator DNA Snapshot/);
  assert.match(report, /font-display mb-4 text-2xl font-bold text-surface">About Your Results/);
  assert.match(report, /font-semibold text-surface mb-3 text-sm uppercase tracking-wide">Risks/);
  assert.match(report, /font-semibold text-surface">\{v\.name\}/);
  assert.doesNotMatch(report, /REPORT_HEADING_CLASS = '[^']*text-charcoal'/);
  assert.doesNotMatch(report, /font-semibold text-charcoal mb-3 text-sm uppercase tracking-wide">Risks/);
  assert.doesNotMatch(report, /font-semibold text-charcoal">\{v\.name\}/);

  assert.ok(contrast('#151515', '#f5f2ef') >= 4.5, 'heading on the light report card');
  assert.ok(contrast('#f5f2ef', '#f5f2ef') < 4.5, 'previous heading colour failed on the light card');
  assert.ok(contrast('#6b6868', '#f5f2ef') >= 4.5, 'small card copy already meets AA');
});
