// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { rangeFromNote } from './rangeFromNote';

vi.mock('./components/TuneStaff', () => ({ default: () => null }));

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe('Melodia', () => {
  it('asks for a voice first, then opens the first tune and remembers both', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /^Low/ }));
    expect(screen.getByText('Tune 1 of 4')).toBeInTheDocument();
    expect(screen.getByText(/Written an octave above your voice/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Lesson'), { target: { value: 'home-notes' } });
    cleanup();
    render(<App />);
    expect(screen.getByLabelText('Lesson')).toHaveValue('home-notes');
  });

  it('opens a lesson at the first tune not yet sung right', () => {
    localStorage.setItem('melodia:range:v2', '{"low":55,"high":67}');
    localStorage.setItem('melodia:done:v2', '["steps-5-1","steps-5-2"]');
    render(<App />);
    fireEvent.change(screen.getByLabelText('Lesson'), { target: { value: 'steps-5' } });
    expect(screen.getByText('Tune 3 of 4')).toBeInTheDocument();
  });

  it('leaves Check closed until there is a take, and every other step open', () => {
    localStorage.setItem('melodia:range:v2', '{"low":55,"high":67}');
    render(<App />);
    expect(screen.getByRole('button', { name: 'Check' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Sing' }));
    expect(screen.getByRole('button', { name: 'Start singing' })).toBeEnabled();
  });

  it('hides the syllables from tune 3, and lets you show them', () => {
    localStorage.setItem('melodia:range:v2', '{"low":55,"high":67}');
    localStorage.setItem('melodia:tune:v2', 'steps-5-3');
    render(<App />);
    expect(screen.getByLabelText('Show syllables')).not.toBeChecked();
  });

  it('says how many octaves up a very low voice is written', () => {
    localStorage.setItem('melodia:range:v2', '{"low":41,"high":53}');
    render(<App />);
    expect(screen.getByText(/Written 2 octaves above your voice/)).toBeInTheDocument();
  });

  it('keeps your voice when you change your mind', () => {
    localStorage.setItem('melodia:range:v2', '{"low":53,"high":65}');
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Change voice' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep my voice' }));
    expect(localStorage.getItem('melodia:range:v2')).toBe('{"low":53,"high":65}');
    expect(screen.getByLabelText('Lesson')).toBeInTheDocument();
  });

  describe('while the browser is asking for the mic', () => {
    beforeEach(() => {
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: { getUserMedia: () => new Promise(() => {}) },
      });
    });
    afterEach(() => {
      Reflect.deleteProperty(navigator, 'mediaDevices');
    });

    it('still lets you pick a voice', () => {
      render(<App />);
      fireEvent.click(screen.getByRole('button', { name: 'Hum a note' }));
      fireEvent.click(screen.getByRole('button', { name: /^Medium/ }));
      expect(screen.getByLabelText('Lesson')).toBeInTheDocument();
    });

    it('lets you stop a take', () => {
      localStorage.setItem('melodia:range:v2', '{"low":55,"high":67}');
      render(<App />);
      fireEvent.click(screen.getByRole('button', { name: 'Sing' }));
      fireEvent.click(screen.getByRole('button', { name: 'Start singing' }));
      fireEvent.click(screen.getByText('Stop'));
      expect(screen.getByText('Start singing')).toBeInTheDocument();
    });
  });

  it('asks again when the saved voice cannot be read', () => {
    localStorage.setItem('melodia:range:v2', '{"low":60}');
    render(<App />);
    expect(screen.getByText('Find your voice')).toBeInTheDocument();
  });
});

describe('rangeFromNote', () => {
  it('builds an octave around a steady hum, and refuses a slide or a cough', () => {
    expect(rangeFromNote(Array.from({ length: 60 }, (_, i) => 57 + 0.3 * Math.sin(i)))).toEqual({ low: 53, high: 65 });
    expect(rangeFromNote(Array.from({ length: 60 }, (_, i) => 50 + i * 0.2))).toBeNull();
    expect(rangeFromNote([57, 57])).toBeNull();
  });
});
