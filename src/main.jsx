import React,{lazy,Suspense,useEffect} from 'react';
import {createRoot} from 'react-dom/client';
import {BrowserRouter,Link,NavLink,Route,Routes,useLocation} from 'react-router-dom';
import {Anchor,BookOpen,Heart,ShoppingBag,Store as ShopIcon,UserRound} from 'lucide-react';
import {Store,useStore} from './state';
import {Detail,Home,Shop} from './shop';
import {AccountLayout,Addresses,Auth,Cart,Checkout,OrderDetail,OrderHistory,Profile,Wishlist} from './customer';
import {Empty,Message} from './ui';
import './styles.css';

const Admin=lazy(()=>import('./admin-routes.jsx'));
const account=Component=><AccountLayout><Component/></AccountLayout>;
function Layout(){
  const {user,cart,error}=useStore(),location=useLocation();
  useEffect(()=>{window.scrollTo(0,0);},[location.pathname]);
  return <>
    <header className="site-header"><div className="wrap header-row">
      <Link className="brand" to="/"><Anchor size={25} aria-hidden="true"/> Harbor <em>&</em> Hearth</Link>
      <nav aria-label="Main navigation">
        <NavLink to="/shop"><ShopIcon size={17}/> Shop</NavLink><NavLink to="/journal"><BookOpen size={17}/> Journal</NavLink>
        <NavLink to="/wishlist"><Heart size={17}/> Wishlist</NavLink>
        <NavLink to={user?'/account':'/login'}><UserRound size={17}/> {user?'Account':'Sign in'}</NavLink>
        {user&&user.role!=='customer'&&<NavLink to="/admin">Workspace</NavLink>}
        <NavLink className="bag" to="/cart"><ShoppingBag size={17}/> Bag <span>{cart.reduce((sum,row)=>sum+row.quantity,0)}</span></NavLink>
      </nav>
    </div></header>
    <main className="wrap">
      <Message error={error}/>
      <Suspense fallback={<p role="status">Loading workspace…</p>}><Routes>
        <Route path="/" element={<Home/>}/><Route path="/shop" element={<Shop/>}/><Route path="/shop/:slug" element={<Detail/>}/>
        <Route path="/journal" element={<Shop blog/>}/><Route path="/journal/:slug" element={<Detail blog/>}/>
        <Route path="/wishlist" element={<Wishlist/>}/><Route path="/cart" element={<Cart/>}/><Route path="/checkout" element={<Checkout/>}/><Route path="/login" element={<Auth/>}/>
        <Route path="/account" element={account(Profile)}/><Route path="/account/addresses" element={account(Addresses)}/>
        <Route path="/account/orders" element={account(OrderHistory)}/><Route path="/account/orders/:id" element={account(OrderDetail)}/>
        <Route path="/admin/*" element={<Admin/>}/>
        <Route path="*" element={<Empty>Page not found. <Link to="/">Return home</Link></Empty>}/>
      </Routes></Suspense>
    </main>
    <footer className="site-footer"><div className="wrap header-row"><Link className="brand" to="/">Harbor <em>&</em> Hearth</Link>
      <nav aria-label="Footer"><Link to="/shop">Shop</Link><Link to="/journal">Journal</Link><Link to="/account/orders">Track an order</Link></nav>
    </div></footer>
  </>;
}
createRoot(document.getElementById('root')).render(<BrowserRouter><Store><Layout/></Store></BrowserRouter>);
