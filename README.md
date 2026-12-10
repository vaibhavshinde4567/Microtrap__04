<div align="center">

<!-- Replace this with a hosted banner/image later, but keep the README visually strong now. -->

# 🌊 HYDROFIBER AI × MICRO TRAP

### Intelligent Microfibre Capture for Cleaner Water

[![Live Demo](https://img.shields.io/badge/Live_Demo-Visit_App-0EA5E9?style=for-the-badge&logo=googlechrome&logoColor=white)](https://microtrap.lovable.app)
[![TypeScript](https://img.shields.io/badge/TypeScript-98.1%25-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Lovable](https://img.shields.io/badge/Built_with-Lovable-FF5A5F?style=for-the-badge&logo=sparkles&logoColor=white)](https://lovable.dev)

<br />

**A smart, low-cost filtration system that captures microfibres at the washing-machine outlet, monitors filter health, and explores a circular reuse pathway for recovered material.**

[Explore the App](https://microtrap.lovable.app) · [How It Works](#-how-it-works) · [Run Locally](#-run-locally) · [Project Roadmap](./roadmap.md)

</div>

---

## ✨ The Vision

Every laundry cycle can release thousands of synthetic microfibres. **Microtrap** brings capture, sensing, automation, visualisation, and circular recovery into one interactive system.

> Capture → Monitor → Clean → Recover → Reuse

The project combines a physical filtration concept with an intelligent dashboard and a procedural 3D demonstration—making an invisible environmental problem visible, measurable, and actionable.

---

## 🌿 Key Features

<table>
<tr>
<td width="50%" valign="top">

### 📊 Intelligent IoT Dashboard

- Live simulation with realistic sensor variation
- Flow, turbidity, pressure, and filter-load readings
- Animated status states and threshold gauges
- AI-style anomaly insights and event history
- Manual washing, cleaning, reset, and fault controls
- Optional ESP32 polling for live device data

</td>
<td width="50%" valign="top">

### 🧊 Interactive 3D Demonstration

- Procedurally built device model
- Animated water and microfibre particles
- 360° orbit, zoom, pan, cutaway, and guided tour
- Live component labels and sensor values
- Motor, LED, OLED, and buzzer state feedback
- Lazy-loaded React Three Fiber experience

</td>
</tr>
<tr>
<td width="50%" valign="top">

### 🔄 Circular Reuse Concept

- Recovery and drying workflow
- Interactive waste calculator
- Desk tile and removable-planter concept
- Material, safety, and handling guidance
- Honesty-first disclaimer for unverified reuse outcomes

</td>
<td width="50%" valign="top">

### 🎓 Educational Storytelling

- Scroll-driven project walkthrough
- Interactive sensor decision flow
- Components and skills breakdown
- Existing-solutions comparison
- Timeline and impact analysis

</td>
</tr>
</table>

---

## 🔧 How It Works

```text
Washing Machine
      │
      ▼
┌─────────────────────┐
│ 1. Inlet & Housing  │  Wastewater enters the transparent chamber
└─────────┬───────────┘
          ▼
┌─────────────────────┐
│ 2. Fine Nylon Mesh  │  50–100 micron mesh captures microfibres
└─────────┬───────────┘
          ▼
┌─────────────────────┐
│ 3. Support Layer   │  Protects and reinforces the filter
└─────────┬───────────┘
          ▼
┌─────────────────────┐
│ 4. Auto Cleaning   │  Motor-driven brush sweeps the mesh
└─────────┬───────────┘
          ▼
┌─────────────────────┐
│ 5. Collection      │  Fibres are recovered and dried
└─────────┬───────────┘
          ▼
  Reuse Investigation
```

The **ESP32** combines flow, turbidity, and pressure readings to estimate filter load.

| State         |        Filter Load | Visual Feedback         |
| :------------ | -----------------: | :---------------------- |
| `NORMAL`      |          Below 40% | Green LED               |
| `CLEAN SOON`  |             40–79% | Yellow LED              |
| `FILTER FULL` |               80%+ | Red LED + buzzer        |
| `CLEANING`    | During brush cycle | Animated cleaning state |

---

## 🧭 Application Pages

| Route           | Purpose                                                                  |
| :-------------- | :----------------------------------------------------------------------- |
| `/`             | Interactive IoT dashboard, live metrics, charts, controls, and event log |
| `/how-it-works` | Project narrative, filtration system, components, timeline, and impact   |
| `/demo`         | Responsive 3D model with guided camera tour and live simulation          |
| `/reuse`        | Circular recovery concept, process, calculator, and desk-tile proposal   |

All pages share the same simulation engine, keeping readings and controls consistent across navigation.

---

## 🧰 Hardware Concept

- ESP32 development board
- Hall-effect flow sensor
- Turbidity sensor
- Pressure sensor
- I2C OLED display
- Green, yellow, and red LEDs
- Piezo buzzer
- Geared motor with brush
- Transparent outer housing
- Fine nylon mesh cylinder
- Collection chamber
- Optional microSD, Wi-Fi, and 3D-printed components

### Sensor Logic

```text
Flow sensor       ─┐
Turbidity sensor  ─┼─> ESP32 ─> Filter-load estimate ─> LED / OLED / Buzzer
Pressure sensor   ─┘
```

---

## 🛠️ Technology Stack

| Area               | Technology                          |
| :----------------- | :---------------------------------- |
| Application        | React 19, TypeScript                |
| Framework          | TanStack Start / TanStack Router    |
| Styling            | Tailwind CSS 4, shadcn/ui, Radix UI |
| Visualisation      | Recharts, Framer Motion             |
| 3D Graphics        | Three.js, React Three Fiber, Drei   |
| Forms & Validation | React Hook Form, Zod                |
| Testing            | Vitest, Testing Library             |
| Build              | Vite 8                              |
| Development        | Lovable                             |

---

## 🚀 Run Locally

### Prerequisites

- **Node.js 20+** recommended
- npm or Bun

### Using npm

```bash
git clone https://github.com/vaibhavshinde4567/microtrap.git
cd microtrap
npm install
npm run dev
```

Open the local URL printed by Vite.

### Using Bun

```bash
bun install
bun run dev
```

### Production build

```bash
npm run build
npm run preview
```

### Quality checks

```bash
npm run lint
npm run test
npm run format
```

---

## 📁 Project Structure

```text
microtrap/
├── public/                 # Static assets
├── src/
│   ├── components/         # UI and 3D components
│   ├── components/three/   # Procedural device modules
│   ├── routes/             # TanStack file-based routes
│   ├── context/            # Shared simulation state
│   ├── hooks/              # Reusable application hooks
│   └── lib/                # Utilities and shared logic
├── package.json
├── vite.config.ts
├── roadmap.md
└── README.md
```

---

## ♻️ Circular Impact

- **Prevent:** Recover microfibres before they reach drains and waterways
- **Inform:** Turn sensor readings into immediate, understandable feedback
- **Maintain:** Automate brush cleaning and highlight filter saturation
- **Investigate:** Explore whether recovered fibres can support durable composite products
- **Inspire:** Encourage visible, low-cost action against an invisible pollutant

> **Conceptual reuse note:** The desk-tile proposal is an exploratory circular-economy concept. Fibre retention, strength, durability, contamination, fire safety, and health effects must be tested before practical use.

Safe handling remains essential: dry the material, avoid airborne fibre dust, and use controlled testing and personal protective equipment.

---

## 🗺️ Roadmap

Current work includes:

- [x] Dashboard and shared simulation provider
- [x] Interactive storytelling and reuse pages
- [x] Procedural 3D device system
- [x] Damped dynamics and quality tiers
- [ ] Resolve remaining hose typing issues
- [ ] Complete desktop/mobile visual verification
- [ ] Test water, fibre, offline, and live-control behaviour
- [ ] Record measured performance limits

See [roadmap.md](./roadmap.md) for the detailed 3D upgrade list.

---

## 🌐 Live Project

- **Application:** https://microtrap.lovable.app
- **Lovable Project:** https://lovable.dev/projects/9c160a41-e666-410a-9d14-53c162d7e40f
- **GitHub:** https://github.com/vaibhavshinde4567/microtrap

---

## 🤝 Contributing

Contributions, calibration ideas, hardware improvements, and performance reports are welcome.

1. Fork the repository
2. Create a focused feature branch
3. Make and test your changes
4. Open a pull request with a clear description

Please keep the shared simulation provider persistent, use TanStack file routes, and preserve lazy loading for heavy 3D routes.

---

## 📜 License

A license has not been selected yet. Until a `LICENSE` file is added, all rights remain with the repository owner.

---

<div align="center">

### CIRCULAR · SUSTAINABLE · FUTURE READY

**Small filter. Visible impact. Cleaner water.**

Built with care for college research, environmental awareness, and open experimentation.

</div>
