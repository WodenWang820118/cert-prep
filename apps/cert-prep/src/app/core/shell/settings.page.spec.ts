import { TestBed } from '@angular/core/testing';
import { CERT_PREP_API } from '../data';
import { SettingsPage } from './settings.page';

describe('SettingsPage', () => {
  function render(): HTMLElement {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [SettingsPage],
      providers: [{ provide: CERT_PREP_API, useValue: {} }],
    });
    const fixture = TestBed.createComponent(SettingsPage);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('says what this version is and how to check it before it is installed', () => {
    const about = render().querySelector('[aria-labelledby="about-title"]');
    expect(about?.querySelector('h2')?.textContent).toBe('Cert Prep 0.1.0-alpha.1');
    expect(about?.textContent).toContain('Unsigned public alpha');
    expect(about?.textContent).toContain('SmartScreen');
    expect(about?.textContent).toContain('SHA-256');
    expect(about?.textContent).toContain(
      'Source files, generated questions, practice answers',
    );
  });

  it('links the packaged documents', () => {
    const links = Array.from(
      render().querySelectorAll<HTMLAnchorElement>('nav a'),
    );
    expect(links.map((link) => link.textContent?.trim())).toEqual([
      'Documentation',
      'Privacy Policy',
      'License',
      'Third-Party Notices',
      'Changelog',
    ]);
    for (const link of links) {
      expect(link.getAttribute('href')).toMatch(/^legal\//);
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toBe('noopener');
    }
  });
});
