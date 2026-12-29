import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '';
  const d = new Date(value.length <= 10 ? `${value}T00:00:00` : value);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('pt-BR');
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '';
  const d = new Date(value);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleString('pt-BR');
}

export function formatNumber(value: number | null | undefined, decimals = 2): string {
  if (value === null || value === undefined || isNaN(value)) return '';
  return value.toLocaleString('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

/** 1.891.724 -> '1,9 mi'; 38.400 -> '38 mil' */
export function formatCompacto(value: number): string {
  const curto = (n: number, casas: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: casas });
  if (Math.abs(value) >= 999_500) return `${curto(value / 1e6, Math.abs(value) >= 1e7 ? 0 : 1)} mi`;
  if (Math.abs(value) >= 1000) return `${curto(value / 1000, 0)} mil`;
  return curto(value, 0);
}

export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || isNaN(value)) return '';
  return `${(value * 100).toLocaleString('pt-BR', { maximumFractionDigits: 0 })}%`;
}

/** AAAAMM corrente deslocado em dias (regra do filtro padrão da lista: hoje-10) */
export function anoMes(offsetDias = 0): number {
  const d = new Date();
  d.setDate(d.getDate() + offsetDias);
  return d.getFullYear() * 100 + (d.getMonth() + 1);
}

/** 202612 -> 'dez/2026' */
export function formatMes(anoMes: number | string): string {
  const s = String(anoMes);
  const nomes = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  return `${nomes[Number(s.slice(4)) - 1] ?? s}/${s.slice(0, 4)}`;
}

/** Dia de hoje no fuso de quem usa (em UTC, depois das 21h já seria amanhã) */
export function hojeISO(): string {
  return new Date().toLocaleDateString('sv-SE');
}
