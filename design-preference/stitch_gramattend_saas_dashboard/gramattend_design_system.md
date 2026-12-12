---
name: "GramAttend Design System"
description: "Lightweight, trustworthy, offline-first multi-school SaaS design system inspired by Linear, Stripe, and Notion."
---

## Overview

GramAttend is an offline-first, multi-school attendance management platform serving Super Admins, School Admins, Teachers, and Parents. The design system embodies clarity, operational trust, and speed—combining the crisp typographic hierarchy of Linear, the structured data density of Stripe, and the calm, approachable utility of Notion. Light-mode first, with clear semantic distinctions between online, offline, pending, synced, and failed states so educators and administrators can act with confidence even in low-connectivity environments.

## Colors

The palette preserves GramAttend's exact brand and semantic colors—Deep Indigo (`#4F46E5`) for primary actions, Blue (`#2563EB`) for secondary highlights, cool Slate surfaces (`#F8FAFC` background, `#FFFFFF` cards, `#0F172A` primary text), and Emerald (`#10B981`), Amber (`#F59E0B`), and Rose (`#F43F5E`) for operational and sync states. Companion container tints and high-contrast text tones are derived from the tonal spreads so every badge, alert, and button meets WCAG AA (4.5:1).

- **Primary & Secondary:** Deep Indigo drives primary CTAs, active navigation states, and focus rings; Blue supports secondary actions and links.
- **Surfaces & Borders:** Cool off-white canvas (`#F8FAFC`) elevates crisp white cards (`#FFFFFF`) separated by subtle `1px` borders (`#E2E8F0`).
- **Semantic & Sync States:** Emerald signals Present and Synced; Amber signals Pending Sync and Offline Warning; Rose signals Absent, Rejected, and Sync Failed. Never use semantic hues decoratively.

```yaml
colors:
  primary: "#4F46E5"
  on-primary: "#FFFFFF"
  primary-container: "#EEF2FF"
  on-primary-container: "#1D00A5"
  secondary: "#2563EB"
  on-secondary: "#FFFFFF"
  secondary-container: "#DBE1FF"
  on-secondary-container: "#002A78"
  background: "#F8FAFC"
  on-background: "#0F172A"
  surface: "#FFFFFF"
  on-surface: "#0F172A"
  surface-container-low: "#F8FAFC"
  surface-container: "#F1F5F9"
  surface-container-high: "#E2E8F0"
  on-surface-variant: "#475569"
  outline: "#CBD5E1"
  outline-variant: "#E2E8F0"
  success: "#10B981"
  on-success: "#002113"
  success-container: "#ECFDF5"
  on-success-container: "#005236"
  warning: "#F59E0B"
  on-warning: "#2A1700"
  warning-container: "#FFFBEB"
  on-warning-container: "#855300"
  danger: "#F43F5E"
  on-danger: "#40000D"
  danger-container: "#FFF1F2"
  on-danger-container: "#92002A"
```

## Typography

**Inter** is used across all display, headline, title, body, and label roles for maximum legibility in data-dense tables, attendance grids, and mobile viewports, paired with **Red Hat Mono** for student IDs, OTP codes, sync timestamps, and tabular metrics. Every numeric metric, percentage, and timestamp uses `tabular-nums` so columns align cleanly.

```yaml
typography:
  display-lg:
    fontFamily: "Inter"
    fontSize: 36px
    fontWeight: 700
    lineHeight: 44px
    letterSpacing: -0.75px
  display-lg-mobile:
    fontFamily: "Inter"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 34px
    letterSpacing: -0.5px
  headline-lg:
    fontFamily: "Inter"
    fontSize: 24px
    fontWeight: 600
    lineHeight: 32px
    letterSpacing: -0.4px
  headline-md:
    fontFamily: "Inter"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: -0.25px
  title-lg:
    fontFamily: "Inter"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: -0.1px
  title-md:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Inter"
    fontSize: 15px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-md:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Inter"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0px
  label-md:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.1px
  label-sm:
    fontFamily: "Inter"
    fontSize: 11px
    fontWeight: 600
    lineHeight: 14px
    letterSpacing: 0.3px
  mono-md:
    fontFamily: "Red Hat Mono"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0px
```

## Layout & Spacing

The application uses a **Fluid Dashboard Shell** on desktop (`1280px+`) with a collapsible `256px` left sidebar (`72px` collapsed), a `64px` sticky top navigation bar, and a scrollable main content canvas (`max-w-[1440px]`) with `24px` page padding and `24px` grid gaps. On tablet and mobile (`< 1024px`), the sidebar collapses into a slide-over drawer, multi-column KPI grids stack to 1–2 columns, and data tables scroll horizontally within their card containers. A strict `4px` base grid governs all spacing.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 40px
  page-margin: 24px
```

## Elevation & Depth

GramAttend uses **Crisp Hairline Borders paired with Subtle Ambient Shadows**—a hallmark of Linear and Stripe. Cards sit on `#F8FAFC` with a `#FFFFFF` fill, a `1px` `#E2E8F0` border, and a whisper-soft `0 1px 2px rgba(15, 23, 42, 0.04)` shadow. Interactive modals, dropdowns, and toasts step up to a diffused `0 10px 25px -5px rgba(15, 23, 42, 0.08)` shadow. Avoid heavy drop shadows or glassmorphism.

## Shapes

Corner radii are measured and consistent: `8px` (`DEFAULT`) for buttons, inputs, and table rows; `12px` (`md`) for cards and panels; `16px` (`lg`) for modals and auth containers; and `9999px` (`full`) for status pills and user avatars.

```yaml
rounded:
  sm: 6px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  xl: 20px
  full: 9999px
```

## Motion & Micro-interaction

Motion is crisp and functional. Button hover/active transitions and toggle switches complete in `120ms`; modals, drawers, and toast notifications enter over `200ms` with an ease-out deceleration curve. Nothing loops or bounces.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 200ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Tone:** Direct, calm, and dependable. Avoid marketing fluff or celebratory buzzwords.
- **Capitalisation:** Sentence case for headings, form labels, and table headers; concise verb-object labels for buttons (`Mark Attendance`, `Retry Sync`, `Approve School`, `Export PDF`).
- **Status Clarity:** Always pair color with an icon and explicit label (`Synced 2m ago`, `3 Pending Offline`, `Sync Failed — Retry`).
- **Numbers & Dates:** Use `tabular-nums` for all attendance counts, percentages (`94.2%`), and dates (`Dec 12, 2026`).

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Modal** → `@components/modal.html` — `modal-standard`, `modal-alert`, `modal-drawer`
- **Table** → `@components/table.html` — `table-standard`, `table-interactive`, `table-selectable`
