import { describe, expect, it } from 'vitest';
import { ingredienserISteg, inkopsnamn, skala, snyggtTal, timrarISteg, tolkaIngrediens } from './recept';

describe('receptet i köket', () => {
  it('tolkar ingredienser och räknar om portioner', () => {
    expect(tolkaIngrediens('2 1/2 dl vetemjöl')).toMatchObject({ mangd: 2.5, enhet: 'dl', namn: 'vetemjöl' });
    expect(tolkaIngrediens('½ dl ströbröd')).toMatchObject({ mangd: 0.5, enhet: 'dl', namn: 'ströbröd' });
    expect(tolkaIngrediens('ca 1–2 tsk salt')).toMatchObject({ mangd: 1, mangdTill: 2, enhet: 'tsk', namn: 'salt' });
    expect(tolkaIngrediens('1 gul lök')).toMatchObject({ mangd: 1, enhet: '', namn: 'gul lök' });
    expect(tolkaIngrediens('Salt och peppar')).toMatchObject({ mangd: null, namn: 'Salt och peppar' });
    expect(skala(tolkaIngrediens('500 g blandfärs'), 1.5)).toBe('750 g blandfärs');
    expect(skala(tolkaIngrediens('½ dl ströbröd'), 3)).toBe('1 ½ dl ströbröd');
    expect(skala(tolkaIngrediens('1 ägg'), 0.5)).toBe('1 ägg');
    expect(snyggtTal(2.5)).toBe('2 ½');
    expect(snyggtTal(1.333)).toBe('1 ⅓');
  });

  it('hittar timrar i stegen', () => {
    expect(timrarISteg('Koka pastan 8–10 minuter i saltat vatten.')).toEqual([{ sek: 480, till: 600, text: '8–10 minuter' }]);
    expect(timrarISteg('Låt degen jäsa under bakduk ca 1 timme.')).toEqual([{ sek: 3600, text: '1 timme' }]);
    expect(timrarISteg('Grädda i mitten av ugnen 225° i 5-7 min.')[0]).toMatchObject({ sek: 300, till: 420 });
    expect(timrarISteg('Stek tre minuter per sida.')).toEqual([{ sek: 180, text: 'tre minuter' }]);
    expect(timrarISteg('Skär löken fint.')).toEqual([]);
  });

  it('ser vilka ingredienser ett steg använder och vad som ska handlas', () => {
    const ingr = ['500 g blandfärs', '1 gul lök', '1 ägg', '1 dl Arla Ko® Standardmjölk', '25 g smör'].map(tolkaIngrediens);
    expect(ingredienserISteg('Hacka löken och blanda med färsen, ägget och mjölken.', ingr)).toEqual([0, 1, 2, 3]);
    expect(ingredienserISteg('Lägg dem på ett fat.', ingr)).toEqual([]);
    expect(ingredienserISteg('Koka i lättsaltat vatten.', [tolkaIngrediens('1 tsk salt')])).toEqual([]);
    expect(ingredienserISteg('Bryn köttbullarna i smöret.', ingr)).toEqual([4]);
    expect(inkopsnamn(ingr[3])).toBe('Standardmjölk');
    expect(inkopsnamn(ingr[1])).toBe('Gul lök');
  });
});

describe('mjöl och mjölk', () => {
  it('blandar inte ihop dem', () => {
    const ingr = ['4 dl vetemjöl', '1 kg mjölig potatis', '6 dl mjölk'].map(tolkaIngrediens);
    expect(ingredienserISteg('Värm mjölken.', ingr)).toEqual([2]);
    expect(ingredienserISteg('Tillsätt mjölet.', ingr)).toEqual([0]);
  });
});

describe('i köksvyn', () => {
  it('rundar styck, tar bort varumärken och ger timrarna korta namn', async () => {
    const { rensa, skalaDelar, timerNamn } = await import('./recept');
    expect(skala(tolkaIngrediens('1 ägg'), 1.25)).toBe('1 ägg');
    expect(skala(tolkaIngrediens('1 gul lök'), 1.25)).toBe('1 ½ gul lök');
    expect(skalaDelar(tolkaIngrediens('2 dl Arla Ko® Standardmjölk'), 1)).toEqual({ mangd: '2 dl', namn: 'Standardmjölk' });
    expect(rensa('25 g Svenskt Smör från Arla®')).toBe('25 g Svenskt Smör');
    expect(timerNamn('Blanda ströbröd och mjölk. Låt svälla i 10 min.', 4)).toBe('Blanda ströbröd');
    expect(timerNamn('Koka i 10 min.', 2)).toBe('Koka');
  });
});

describe('rubriker i ingredienslistan', () => {
  it('räknas inte som varor i stegen', () => {
    const ingr = ['# Topping', '50 g smör'].map(tolkaIngrediens);
    expect(ingredienserISteg('Toppingen: bryn smöret.', ingr)).toEqual([1]);
  });
});
