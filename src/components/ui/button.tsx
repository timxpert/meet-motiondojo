import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/cn';

export const buttonVariants = cva(
  'inline-flex shrink-0 items-center justify-center gap-2 rounded-control font-semibold whitespace-nowrap transition-colors disabled:opacity-50 [&_svg]:size-[1.15em] [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        primary: 'bg-ink text-white hover:bg-[#333]',
        violet: 'bg-violet text-white hover:bg-violet-deep',
        light: 'bg-white text-ink hover:bg-[#dedede]', // on black,
        outline: 'border border-line bg-paper text-ink hover:bg-tint',
        ghost: 'text-ink hover:bg-tint',
        danger: 'bg-danger text-white hover:bg-[#a31616]',
        dark: 'bg-stage text-on-dark hover:bg-stage-line',
        panel: 'bg-stage-line text-on-dark hover:bg-[#525252]', // on the classroom's side panel
      },
      size: { md: 'h-11 px-4 text-[15px]', sm: 'h-9 px-3 text-sm', lg: 'h-13 px-6 text-base', icon: 'size-11' },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
);
export type ButtonProps = ComponentProps<'button'> & VariantProps<typeof buttonVariants>;
export const Button = ({ className, variant, size, type = 'button', ...p }: ButtonProps) => <button type={type} className={cn(buttonVariants({ variant, size }), className)} {...p} />;
