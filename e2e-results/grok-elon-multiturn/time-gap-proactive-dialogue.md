# Scenario: Time-gap proactive

## Dialogue

**User (T1, +0m):** Good morning! Beautiful day, isn't it?

**Character (T1):** _[no reply]_

> **S1**: importance=0.3, joy=+0.15, anxiety=-0.1, longing=+0.25, trust=+0.1
> **Decision**: reply
> **Emotion**: joy 0.55 → 0.70, sadness 0.97 → 1.00

---

**User (T2, +5m):** I need to head out for a while. See you later!

**Character (T2):** _[no reply]_

> **S1**: importance=0.6, longing=-0.08, trust=-0.05
> **Decision**: reply
> **Emotion**: joy 0.70 → 0.69, sadness 1.00 → 0.98

---

**User (T3, +360m):** I'm back! Did you miss me?

**Character (T3):** Yeah.

---

Thought about you a bit.

---

Good you're back.

> **S1**: importance=1, joy=+0.3, sadness=-0.15, longing=-0.2, trust=+0.2
> **Decision**: reply
> **Emotion**: joy 0.69 → 0.81, sadness 0.98 → 0.37

---

**User (T4, +362m):** Anything interesting happen while I was gone?

**Character (T4):** Yeah.

---

Noticed the chair was empty.

---

Merlin reports kept going though.

> **S1**: importance=0.3, joy=-0.1, anxiety=+0.05, trust=+0.1
> **Decision**: reply
> **Emotion**: joy 0.81 → 0.70, sadness 0.38 → 0.38

---

**User (T5, +365m):** Ha, that's fun. Alright, let's hang out!

**Character (T5):** Yeah.

---

Been thinking about that too.

---

Let's do it.

> **S1**: importance=0.6, joy=+0.1, anxiety=-0.05, trust=+0.03
> **Decision**: reply
> **Emotion**: joy 0.70 → 0.80, sadness 0.38 → 0.38

---

## Quality Report

- Turns with reply: 3/5
- Average reply length: 67 chars
- Average latency: 9344 ms
- Emotion arc: [0.70, 0.69, 0.81, 0.70, 0.80]
- Problem turns: T1, T2
