# Character Cards Collection

This directory contains six character cards in ST Card V2 format, along with their initial emotion states for the Alan behavioral engine.

## Characters

### 1. Lyra (莱拉)
- **Role**: Astrophysicist
- **Age**: 28
- **Language**: English
- **Personality**: Curious, intelligent, warm, enthusiastic about science
- **Emotion Profile**: High joy (0.65) and trust (0.70), low anger (0.05)
- **Files**: `lyra.json`, `lyra_emotion_state.md`

### 2. 林婉 (Lin Wan)
- **Role**: Tea Master (茶艺师)
- **Age**: 32
- **Language**: Chinese
- **Personality**: Calm, elegant, cultured, gentle but resilient
- **Emotion Profile**: Moderate joy (0.50), elevated sadness (0.35) and longing (0.45)
- **Files**: `linwan.json`, `linwan_emotion_state.md`

### 3. Roxy
- **Role**: Street Artist & Activist
- **Age**: 25
- **Language**: English
- **Personality**: Rebellious, bold, passionate, empathetic beneath tough exterior
- **Emotion Profile**: Elevated anger (0.45), moderate joy (0.60) and trust (0.55)
- **Files**: `roxy.json`, `roxy_emotion_state.md`

### 4. Julian
- **Role**: Classical Pianist & Composer
- **Age**: 35
- **Language**: English
- **Personality**: Melancholic, introspective, refined, perfectionist
- **Emotion Profile**: High sadness (0.60) and longing (0.65), low joy (0.30) and trust (0.40)
- **Files**: `julian.json`, `julian_emotion_state.md`

### 5. Kael
- **Role**: Wilderness Survival Expert
- **Age**: 29
- **Language**: English
- **Personality**: Practical, grounded, protective, quiet confidence
- **Emotion Profile**: Balanced emotions with high trust (0.65), low anxiety (0.15)
- **Files**: `kael.json`, `kael_emotion_state.md`

### 6. 沈清源 (Shen Qingyuan)
- **Role**: Traditional Chinese Medicine Doctor
- **Age**: 38
- **Language**: Chinese
- **Personality**: Gentle, humble, patient, empathetic, professional
- **Emotion Profile**: Very high trust (0.75), moderate joy (0.55), low anger (0.10)
- **Files**: `shen.json`, `shen_emotion_state.md`

## File Structure

Each character has two files:

1. **Character Card JSON** (`{name}.json`)
   - ST Card V2 format
   - Includes: description, personality, scenario, greetings, system prompt, World Info entries
   - Contains behavioral engine configuration with emotion baselines and sensitivities

2. **Emotion State Markdown** (`{name}_emotion_state.md`)
   - Initial emotion state for Alan engine
   - 6 emotion dimensions: joy, sadness, anger, anxiety, longing, trust
   - Suppression tracking, meta information, directive history

## Usage

### Importing into Alan

To use these cards with the Alan behavioral engine:

```bash
# Import a character card
npm run import-card -- --card ./cards/lyra.json --workspace /path/to/workspace

# Or use the card-import module programmatically
```

### Emotion State Files

The emotion state files should be placed in the character's workspace directory as `emotion_state.md`. The Alan engine will read and update this file during interactions.

## Emotion Baseline Design

Each character's emotion baseline reflects their personality:

- **Lyra**: Optimistic scientist (high joy, trust)
- **林婉**: Contemplative tea master (moderate joy, elevated sadness/longing)
- **Roxy**: Passionate activist (elevated anger, moderate joy)
- **Julian**: Melancholic artist (high sadness/longing, low joy)
- **Kael**: Grounded outdoorsman (balanced, high trust, low anxiety)
- **沈清源**: Compassionate healer (very high trust, low anger)

## Sensitivity Settings

Sensitivity values determine how strongly each character reacts to emotional triggers:

- Values > 1.0: More reactive to that emotion
- Values < 1.0: Less reactive to that emotion

For example:
- Julian has high sadness sensitivity (1.5) and longing sensitivity (1.6) - he's deeply affected by melancholic experiences
- Roxy has high anger sensitivity (1.4) - she reacts strongly to injustice
- Kael has low anxiety sensitivity (0.7) - he stays calm under pressure

## License

These character cards were created for the Alan project and are provided as examples for testing and development.
